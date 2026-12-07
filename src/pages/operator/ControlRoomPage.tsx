import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  FastForward,
  Film,
  Flame,
  Gift,
  Grid3X3,
  Keyboard,
  Layers,
  Maximize2,
  Megaphone,
  Minimize2,
  Monitor,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  SkipForward,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import type {
  CanonicalStageScene,
  DrawAnimationSettings,
  DrawOrchestratorState,
  DrawRecord,
  DrawSettings,
  GrandPrizeExperienceSettings,
  OperatorRoute,
  Prize,
  StageLiveEffectOverrides,
  StageSyncPayload,
  WinningCandidate,
} from '@/types';
import { StorageService } from '@/services/storage';
import { stageSync } from '@/services/stageSync';
import { soundEngine } from '@/services/audio';
import { normalizePercentVolume } from '@/services/stageAudioDirector';
import {
  drawShowOrchestrator,
  recordToWinningCandidate,
  type DrawShowOrchestratorSnapshot,
} from '@/services/drawShowOrchestrator';
import { projectorWindow, type ProjectorStatusSnapshot } from '@/services/projectorWindow';
import { realtimeClient, type RealtimeStatusSnapshot } from '@/services/realtimeClient';
import {
  DEFAULT_GRAND_PRIZE_EXPERIENCE_SETTINGS,
  isGrandPrizeExperienceActive,
  sanitizeAnimationSettings,
  sanitizeStageBranding,
} from '@/constants/animationSettings';
import { BcaStageDisplay } from '@/components/stage/bca/BcaStageDisplay';
import { DrawAnimationStyleSection } from '@/components/operator/DrawAnimationStyleSection';
import { ControlRoomMcVerificationPanel } from '@/components/operator/ControlRoomMcVerificationPanel';
import { getDrawAnimationPresetMeta } from '@/utils/presetAnimations';
import {
  formatPrizeTierLabel,
  getPrizeTierBadgeMeta,
  usePrizeTiers,
} from '@/utils/prizeTierCatalog';
import type { DrawAnimationPresetId } from '@/types';
import { Button } from '@/components/common/Button';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import { Badge, type BadgeTone, Select } from '@/components/ui';

export interface ControlRoomPageProps {
  preparedPrize: Prize | null;
  currentStageScene: CanonicalStageScene;
  isProjectorConnected: boolean;
  drawMode: 'single' | 'multiple';
  multiDrawQuantity: number;
  onChangeDrawMode: (mode: 'single' | 'multiple') => void;
  onChangeMultiDrawQuantity: (qty: number) => void;
  onSelectPreparedPrize: (prize: Prize | null) => void;
  onLaunchStageWindow: () => Promise<void> | void;
  onCloseStageWindow: () => Promise<void> | void;
  onNavigate: (route: OperatorRoute) => void;
  onDataChanged?: () => void;
}

interface ActivityLogEntry {
  id: string;
  time: string;
  action: string;
  detail: string;
  tone: 'info' | 'success' | 'warning' | 'gold';
}

interface PendingConfirmationState {
  title: string;
  description: string;
  confirmLabel: string;
  variant: 'destructive' | 'warning' | 'primary';
  onConfirm: () => void;
}

const ACTIVE_ROLLING_SCENES = new Set<CanonicalStageScene>([
  'COUNTDOWN',
  'BOX_ANIMATION',
  'BOX_REVEAL',
  'NUMBER_SELECTION',
]);

function formatSceneDisplayName(scene: CanonicalStageScene): string {
  switch (scene) {
    case 'WELCOME':
      return 'Standby / Welcome Screen';
    case 'DRAW_PREPARATION':
    case 'READY':
      return 'Prize Preview';
    case 'COUNTDOWN':
      return 'Countdown';
    case 'BOX_ANIMATION':
      return 'Prize Box Entrance & Orbit';
    case 'BOX_REVEAL':
      return 'Prize Box Opening';
    case 'NUMBER_SELECTION':
      return 'Number Rolling';
    case 'WINNER_REVEAL':
      return 'Winner Reveal';
    case 'WINNER_CONFIRMED':
      return 'Winner Celebration';
    case 'NEXT_DRAW':
      return 'Post-Draw Transition';
    case 'FINAL_CELEBRATION':
      return 'Final Ceremony';
    default:
      return scene;
  }
}

function formatOrchestratorStateLabel(
  state: DrawOrchestratorState,
  scene: CanonicalStageScene,
  isPaused: boolean
): string {
  if (isPaused || state === 'PAUSED') return 'PAUSED';
  if (state !== 'IDLE') {
    return state.replace(/_/g, ' ');
  }
  switch (scene) {
    case 'WELCOME':
      return 'IDLE · STANDBY';
    case 'DRAW_PREPARATION':
    case 'READY':
      return 'PRIZE PREVIEW';
    case 'BOX_ANIMATION':
      return 'BOX ENTRANCE';
    case 'BOX_REVEAL':
      return 'BOX OPENING';
    case 'NUMBER_SELECTION':
      return 'NUMBER ROLLING';
    case 'WINNER_REVEAL':
      return 'WINNER REVEAL';
    case 'WINNER_CONFIRMED':
      return 'WINNER CELEBRATION';
    case 'FINAL_CELEBRATION':
      return 'FINAL CEREMONY';
    default:
      return 'IDLE';
  }
}

function formatTierLabel(tier?: Prize['prize_tier']): string {
  return formatPrizeTierLabel(tier);
}

function getTierBadgeTone(tier?: Prize['prize_tier']): BadgeTone {
  return getPrizeTierBadgeMeta(tier).tone;
}

function formatNowTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatElapsedMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const tenths = Math.floor((ms % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

const ShowElapsedClock: React.FC<{ fallbackElapsedMs: number; isRunning: boolean }> = ({
  fallbackElapsedMs,
  isRunning,
}) => {
  const [liveElapsedMs, setLiveElapsedMs] = useState(fallbackElapsedMs);

  useEffect(() => {
    return drawShowOrchestrator.subscribeElapsed(setLiveElapsedMs);
  }, []);

  return <span>{formatElapsedMs(isRunning ? liveElapsedMs : fallbackElapsedMs)}</span>;
};

const BLOCKED_MONITOR_CELEBRATE_PHASES = new Set<DrawOrchestratorState>([
  'PRIZE_SHOWCASE',
  'BOX_ENTRANCE',
  'BOX_IDLE',
  'BOX_OPENING',
  'NUMBER_ROLLING',
  'WINNER_REVEAL',
  'PAUSED',
]);

export const ControlRoomPage: React.FC<ControlRoomPageProps> = ({
  preparedPrize,
  currentStageScene,
  isProjectorConnected,
  drawMode,
  multiDrawQuantity,
  onChangeDrawMode,
  onChangeMultiDrawQuantity,
  onSelectPreparedPrize,
  onLaunchStageWindow,
  onCloseStageWindow,
  onDataChanged,
}) => {
  // Data state
  const { tiers: prizeTiers } = usePrizeTiers();
  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [eligiblePoolCount, setEligiblePoolCount] = useState<number>(0);
  const [sampleBibs, setSampleBibs] = useState<string[]>([]);
  const [drawHistory, setDrawHistory] = useState<DrawRecord[]>([]);
  const [drawSettings, setDrawSettings] = useState<DrawSettings | null>(null);
  const [animationSettings, setAnimationSettings] = useState<DrawAnimationSettings>(() =>
    stageSync.getAnimationSettings()
  );
  const [grandPrizeSettings, setGrandPrizeSettings] = useState<GrandPrizeExperienceSettings>(() =>
    stageSync.getGrandPrizeExperienceSettings()
  );
  const [stageState, setStageState] = useState<StageSyncPayload>(() => stageSync.getSnapshot());
  const [projectorSnap, setProjectorSnap] = useState<ProjectorStatusSnapshot>(() =>
    projectorWindow.getSnapshot()
  );
  const [wsStatus, setWsStatus] = useState<RealtimeStatusSnapshot>(() =>
    realtimeClient.getStatus()
  );
  const [isSyncingProjector, setIsSyncingProjector] = useState(false);
  const [orchestratorSnap, setOrchestratorSnap] = useState<DrawShowOrchestratorSnapshot>(() =>
    drawShowOrchestrator.getSnapshot()
  );

  // Active draw execution state
  const [pendingRecords, setPendingRecords] = useState<DrawRecord[]>([]);
  const [isExecutingDraw, setIsExecutingDraw] = useState(false);
  const [isMcVerifying, setIsMcVerifying] = useState(false);
  const [mcSkipReason, setMcSkipReason] = useState('Peserta tidak hadir saat dipanggil MC');
  const [mcLedgerSearch, setMcLedgerSearch] = useState('');
  const [ceremonyTierFilter, setCeremonyTierFilter] = useState<string>('all');
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);
  const [operatorMonitorAudio, setOperatorMonitorAudio] = useState(false);
  const [previewScale, setPreviewScale] = useState<number>(0.34);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const hasHydratedInitialAnimRef = useRef<boolean>(false);
  const celebrateCooldownRef = useRef<number>(0);
  const [confirmState, setConfirmState] = useState<PendingConfirmationState | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [statusToastTone, setStatusToastTone] = useState<'info' | 'error' | 'gold'>('info');
  const [monitorError, setMonitorError] = useState<string | null>(null);
  const [monitorClickFeedback, setMonitorClickFeedback] = useState<{
    id: number;
    xPct: number;
    yPct: number;
    isGrand: boolean;
  } | null>(null);

  // Collapsible secondary drawer states
  const [openDrawer, setOpenDrawer] = useState<
    'overrides' | 'celebration' | 'audio' | 'calling' | 'logs' | null
  >(null);

  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>(() => [
    {
      id: 'init-1',
      time: formatNowTime(),
      action: 'Control Room initialized',
      detail: 'Automated Draw Show Orchestrator online and synchronized with Stage Room',
      tone: 'info',
    },
  ]);

  const appendLog = useCallback(
    (action: string, detail: string, tone: ActivityLogEntry['tone'] = 'info') => {
      setActivityLogs((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          time: formatNowTime(),
          action,
          detail,
          tone,
        },
        ...prev.slice(0, 39),
      ]);
    },
    []
  );

  const showToast = useCallback(
    (msg: string, tone: 'info' | 'error' | 'gold' = 'info') => {
      setStatusToastTone(tone);
      setStatusToast(msg);
    },
    []
  );

  useEffect(() => {
    if (!statusToast) return;
    const t = window.setTimeout(() => setStatusToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [statusToast]);

  useEffect(() => {
    if (!monitorClickFeedback) return;
    const t = window.setTimeout(() => setMonitorClickFeedback(null), 780);
    return () => window.clearTimeout(t);
  }, [monitorClickFeedback]);

  useEffect(() => {
    if (!monitorError) return;
    const t = window.setTimeout(() => setMonitorError(null), 4800);
    return () => window.clearTimeout(t);
  }, [monitorError]);

  useEffect(() => {
    const el = previewContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateScale = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setPreviewScale(Math.max(0.18, Math.min(rect.width / 1920, rect.height / 1080)));
      }
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isFullscreenPreview]);

  const loadData = useCallback(async () => {
    const [prizeList, history, settings, stagePublic] = await Promise.all([
      StorageService.getPrizes(),
      StorageService.getDrawHistory(),
      StorageService.getSettings(),
      StorageService.getStagePublicData(),
    ]);

    setPrizes(prizeList);
    setEligiblePoolCount(stagePublic.eligible_pool_count);
    setSampleBibs((stagePublic.sample_bibs || []).slice(0, 120));
    setDrawHistory(history);
    setDrawSettings(settings);
    if (settings.animation_settings && !hasHydratedInitialAnimRef.current) {
      hasHydratedInitialAnimRef.current = true;
      const cleanDbAnim = sanitizeAnimationSettings(settings.animation_settings);
      setAnimationSettings(cleanDbAnim);
      stageSync.publishAnimationSettings(cleanDbAnim);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  // Subscribe to stageSync, animationSettings, projectorWindow, drawShowOrchestrator, and realtimeClient
  useEffect(() => {
    let reloadTimer: number | null = null;
    const scheduleLoadData = () => {
      if (reloadTimer !== null) return;
      reloadTimer = window.setTimeout(() => {
        reloadTimer = null;
        void loadData();
      }, 120);
    };

    const unsubStage = stageSync.subscribe((payload) => {
      setStageState(payload);
    });
    const unsubAnim = stageSync.subscribeAnimationSettings((settings) => {
      setAnimationSettings(settings);
      setGrandPrizeSettings(
        settings.grandPrizeExperience ?? DEFAULT_GRAND_PRIZE_EXPERIENCE_SETTINGS
      );
    });
    const unsubPrizes = stageSync.subscribePrizes(() => {
      scheduleLoadData();
    });
    const unsubProj = projectorWindow.subscribe((snap) => {
      setProjectorSnap(snap);
    });
    const unsubOrch = drawShowOrchestrator.subscribe((snap) => {
      setOrchestratorSnap(snap);
    });
    const unsubRealtime = realtimeClient.subscribe('*', (ev) => {
      if (
        ev.event === 'stage.pong' ||
        ev.event === 'stage.ping' ||
        ev.event === 'prizes.ack' ||
        ev.event === 'clients.updated' ||
        ev.event === 'stage.state_updated' ||
        ev.event === 'pong'
      ) {
        return;
      }
      scheduleLoadData();
    });
    const unsubWsStatus = realtimeClient.subscribeStatus((snap) => {
      setWsStatus(snap);
    });

    return () => {
      if (reloadTimer !== null) {
        window.clearTimeout(reloadTimer);
      }
      unsubStage();
      unsubAnim();
      unsubPrizes();
      unsubProj();
      unsubOrch();
      unsubRealtime();
      unsubWsStatus();
    };
  }, [loadData]);

  const selectedPrize = useMemo<Prize | null>(() => {
    if (preparedPrize) {
      return prizes.find((p) => p.id === preparedPrize.id) || preparedPrize;
    }
    if (stageState.prize) {
      return prizes.find((p) => p.id === stageState.prize?.id) || stageState.prize;
    }
    return prizes.find((p) => p.remaining_quantity > 0) || prizes[0] || null;
  }, [preparedPrize, prizes, stageState.prize]);

  const isGrandPrizeSelected = useMemo(
    () => (selectedPrize ? isGrandPrizeExperienceActive(selectedPrize, animationSettings) : false),
    [selectedPrize, animationSettings]
  );

  const confirmedWinners = useMemo(
    () => drawHistory.filter((d) => d.draw_status === 'confirmed' && d.call_status !== 'skipped'),
    [drawHistory]
  );

  const activeMcRecords = useMemo<DrawRecord[]>(() => {
    const historyMap = new Map(drawHistory.map((d) => [d.id, d]));
    if (pendingRecords.length > 0) {
      return pendingRecords
        .map((r) => historyMap.get(r.id) || r)
        .filter((r) => r.draw_status !== 'invalidated');
    }
    if (!selectedPrize) return [];
    return drawHistory.filter(
      (d) =>
        d.prize_id === selectedPrize.id &&
        d.draw_status === 'pending_confirmation' &&
        d.call_status !== 'skipped'
    );
  }, [pendingRecords, drawHistory, selectedPrize]);

  const filteredMcLedgerDraws = useMemo(() => {
    const q = mcLedgerSearch.trim().toLowerCase();
    return drawHistory
      .filter((d) => d.draw_status !== 'invalidated')
      .filter((d) => {
        if (!q) return true;
        return (
          d.bib_number_snapshot.toLowerCase().includes(q) ||
          d.participant_name_snapshot.toLowerCase().includes(q) ||
          d.prize_name.toLowerCase().includes(q)
        );
      })
      .slice(0, 40);
  }, [drawHistory, mcLedgerSearch]);

  const currentStageWinners = useMemo<WinningCandidate[]>(() => {
    if (stageState.winners && stageState.winners.length > 0) {
      return stageState.winners;
    }
    if (stageState.multiWinnersQueue && stageState.multiWinnersQueue.length > 0) {
      return stageState.multiWinnersQueue;
    }
    if (stageState.winner) {
      return [stageState.winner];
    }
    return [];
  }, [stageState.winners, stageState.multiWinnersQueue, stageState.winner]);

  const prizeExistingRecords = useMemo<DrawRecord[]>(() => {
    if (pendingRecords.length > 0) {
      return pendingRecords;
    }
    if (orchestratorSnap.records.length > 0) {
      return orchestratorSnap.records;
    }
    if (!selectedPrize) return [];
    const matching = drawHistory.filter(
      (d) => d.prize_id === selectedPrize.id && d.draw_status !== 'invalidated'
    );
    if (matching.length === 0) return [];
    const latestBatchId = matching[0].draw_batch_id;
    if (latestBatchId) {
      return matching.filter((d) => d.draw_batch_id === latestBatchId);
    }
    return [matching[0]];
  }, [pendingRecords, orchestratorSnap.records, drawHistory, selectedPrize]);

  const existingCandidates = useMemo<WinningCandidate[]>(() => {
    if (currentStageWinners.length > 0) {
      return currentStageWinners;
    }
    if (orchestratorSnap.winners.length > 0) {
      return orchestratorSnap.winners;
    }
    if (prizeExistingRecords.length > 0) {
      return prizeExistingRecords.map((rec) =>
        recordToWinningCandidate(rec, prizeExistingRecords.length)
      );
    }
    return [];
  }, [currentStageWinners, orchestratorSnap.winners, prizeExistingRecords]);

  const prizeAllWinnersCount = useMemo(() => {
    if (!selectedPrize) return 0;
    return drawHistory.filter(
      (d) =>
        d.prize_id === selectedPrize.id &&
        d.draw_status === 'confirmed' &&
        d.call_status !== 'skipped'
    ).length;
  }, [drawHistory, selectedPrize]);

  const prizeSkippedCount = useMemo(() => {
    if (!selectedPrize) return 0;
    return drawHistory.filter(
      (d) => d.prize_id === selectedPrize.id && d.call_status === 'skipped'
    ).length;
  }, [drawHistory, selectedPrize]);

  const isRollingNow =
    ACTIVE_ROLLING_SCENES.has(currentStageScene) ||
    isExecutingDraw ||
    orchestratorSnap.isRunning;

  const isStagePaused = Boolean(stageState.isPaused || orchestratorSnap.isPaused);
  const isProjectorLive = Boolean(isProjectorConnected || projectorSnap.state === 'connected');

  const activeStagePrize = stageState.upcomingPrize ?? stageState.prize ?? selectedPrize;
  const isStageGrandActive = useMemo(
    () =>
      activeStagePrize
        ? isGrandPrizeExperienceActive(activeStagePrize, {
            ...sanitizeAnimationSettings(
              ACTIVE_ROLLING_SCENES.has(currentStageScene) && stageState.animationSettingsSnapshot
                ? stageState.animationSettingsSnapshot
                : animationSettings
            ),
            grandPrizeExperience: grandPrizeSettings,
          })
        : false,
    [
      activeStagePrize,
      currentStageScene,
      stageState.animationSettingsSnapshot,
      animationSettings,
      grandPrizeSettings,
    ]
  );

  const hasRevealedWinners = currentStageWinners.length > 0;
  const isMonitorCelebrateReady =
    currentStageScene === 'WINNER_CONFIRMED' &&
    hasRevealedWinners &&
    !isStagePaused &&
    !BLOCKED_MONITOR_CELEBRATE_PHASES.has(orchestratorSnap.state) &&
    !BLOCKED_MONITOR_CELEBRATE_PHASES.has(stageState.orchestratorState ?? 'IDLE');

  const visibleMonitorError = isMonitorCelebrateReady && !isProjectorLive ? monitorError : null;

  const liveEffects = useMemo<StageLiveEffectOverrides>(
    () => ({
      enableAmbientParticles: stageState.liveEffectOverrides?.enableAmbientParticles ?? true,
      enableCardGlow: stageState.liveEffectOverrides?.enableCardGlow ?? true,
      enableLightSweep: stageState.liveEffectOverrides?.enableLightSweep ?? true,
      audioMuted: stageState.liveEffectOverrides?.audioMuted ?? false,
      masterAudioEnabled:
        stageState.liveEffectOverrides?.masterAudioEnabled ?? drawSettings?.sound_enabled ?? true,
      masterVolume: normalizePercentVolume(
        stageState.liveEffectOverrides?.masterVolume ?? drawSettings?.sfx_volume,
        85
      ),
      sfxEnabled: stageState.liveEffectOverrides?.sfxEnabled ?? true,
      grandPrizeAudioEnabled:
        stageState.liveEffectOverrides?.grandPrizeAudioEnabled ??
        grandPrizeSettings.soundEnabled ??
        true,
    }),
    [stageState.liveEffectOverrides, drawSettings, grandPrizeSettings.soundEnabled]
  );

  // =========================================================================
  // Projector Management Handlers
  // =========================================================================

  const handleOpenProjector = useCallback(async () => {
    await onLaunchStageWindow();
    const snap = projectorWindow.getSnapshot();
    const hasError = Boolean(snap.errorMessage);
    appendLog(
      'Open Projector Display',
      hasError ? snap.errorMessage || 'Projector window error' : 'Projector launch requested',
      hasError ? 'warning' : 'success'
    );
    showToast('Projector display window launched');
  }, [appendLog, onLaunchStageWindow, showToast]);

  const handleSyncProjector = useCallback(async () => {
    setIsSyncingProjector(true);
    try {
      stageSync.requestStageRefresh();
      stageSync.pingProjector();
      await projectorWindow.refreshDisplay();
      await projectorWindow.reconnectDisplay();
      appendLog('Synchronize Display', 'Broadcast state & animation settings synced', 'info');
      showToast('Projector display synchronized');
    } finally {
      window.setTimeout(() => setIsSyncingProjector(false), 450);
    }
  }, [appendLog, showToast]);

  const handleCloseProjector = useCallback(async () => {
    await onCloseStageWindow();
    appendLog('Close Projector', 'Projector display window closed', 'warning');
    showToast('Projector display closed');
  }, [appendLog, onCloseStageWindow, showToast]);

  // =========================================================================
  // Screen Switching Handlers (Standby Screen <-> Prize Preview <-> Final Ceremony)
  // =========================================================================

  const commitScreenSwitch = useCallback(
    (targetScene: CanonicalStageScene, label: string) => {
      if (targetScene === 'WELCOME') {
        drawShowOrchestrator.returnToStandby();
        appendLog(`Screen switched: ${label}`, 'Returned projector to Standby Screen', 'info');
        showToast(`Projector screen: ${label}`);
        return;
      }

      if (targetScene === 'DRAW_PREPARATION' && selectedPrize) {
        drawShowOrchestrator.prepareDraw({
          prize: selectedPrize,
          poolSize: eligiblePoolCount,
          sampleBibs,
          drawMode,
          multiDrawQuantity,
        });
        appendLog(
          `Screen switched: ${label}`,
          `Prize Preview prepared for ${selectedPrize.name}`,
          'info'
        );
        showToast(`Projector screen: ${label}`);
        return;
      }

      const targetPrize = selectedPrize || stageState.prize;
      const completedCount = targetPrize
        ? Math.max(0, targetPrize.quantity - targetPrize.remaining_quantity)
        : 0;
      const nextDrawNum = targetPrize
        ? Math.min(targetPrize.quantity, completedCount + 1)
        : 1;

      const needsWinnerPayload =
        targetScene === 'NUMBER_SELECTION' ||
        targetScene === 'WINNER_REVEAL' ||
        targetScene === 'WINNER_CONFIRMED';

      stageSync.publish(targetScene, {
        prize: targetPrize ?? null,
        upcomingPrize: targetPrize ?? null,
        poolSize: eligiblePoolCount,
        countdown: 0,
        drawNumber: nextDrawNum,
        totalDrawsForPrize: targetPrize?.quantity ?? 1,
        completedDrawsForPrize: completedCount,
        winner: needsWinnerPayload ? existingCandidates[0] || null : null,
        winners: needsWinnerPayload ? existingCandidates : undefined,
        multiWinnersQueue: needsWinnerPayload ? existingCandidates : undefined,
        totalMultiWinners: needsWinnerPayload ? existingCandidates.length : 0,
        sampleBibs,
        animationSettingsSnapshot: ACTIVE_ROLLING_SCENES.has(targetScene)
          ? sanitizeAnimationSettings(stageSync.getAnimationSettings())
          : undefined,
        isPreviewSimulation: false,
        isPaused: false,
      });

      appendLog(`Screen switched: ${label}`, `Projector transitioned to ${targetScene}`, 'info');
      showToast(`Projector screen: ${label}`);
    },
    [
      appendLog,
      drawMode,
      eligiblePoolCount,
      existingCandidates,
      multiDrawQuantity,
      sampleBibs,
      selectedPrize,
      showToast,
      stageState.prize,
    ]
  );

  const activeShowcasePrizes = useMemo(
    () => prizes.filter((p) => p.status !== 'archived'),
    [prizes]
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
        label: formatTierLabel(rawCode),
        count: countsByCode.get(normalized) ?? 0,
      });
    }

    return options;
  }, [activeShowcasePrizes, prizeTiers]);

  const activeOrbitalTierFilter = useMemo(() => {
    const raw = (stageState.orbitalShowcaseTierFilter || '').trim();
    if (!raw || raw.toLowerCase() === 'all') return 'all';
    const matched = orbitalShowcaseTierOptions.find(
      (opt) => opt.code.trim().toLowerCase() === raw.toLowerCase()
    );
    return matched ? matched.code : raw;
  }, [stageState.orbitalShowcaseTierFilter, orbitalShowcaseTierOptions]);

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
      label: matched?.label ?? formatTierLabel(activeOrbitalTierFilter),
      count: matched?.count ?? 0,
      isFiltered: true,
    };
  }, [activeOrbitalTierFilter, activeShowcasePrizes.length, orbitalShowcaseTierOptions]);

  const handleChangeOrbitalShowcaseTier = useCallback(
    (nextTierValue: string) => {
      const normalized = nextTierValue.trim();
      const isAll = !normalized || normalized.toLowerCase() === 'all';
      stageSync.setOrbitalShowcaseTierFilter(isAll ? null : normalized);
      const matched = orbitalShowcaseTierOptions.find(
        (opt) => opt.code.trim().toLowerCase() === normalized.toLowerCase()
      );
      const label = isAll ? 'Semua Hadiah' : (matched?.label ?? formatTierLabel(normalized));
      const count = isAll ? activeShowcasePrizes.length : (matched?.count ?? 0);
      appendLog(
        '3D Orbital Showcase Filter',
        `Grup aktif: ${label} (${count} hadiah)`,
        'info'
      );
      showToast(`3D Orbital Showcase: ${label} (${count} hadiah)`);
    },
    [activeShowcasePrizes.length, appendLog, orbitalShowcaseTierOptions, showToast]
  );

  const commitShowOrbitalShowcase = useCallback(
    (tierOverride?: string) => {
      const targetTier = tierOverride !== undefined ? tierOverride : activeOrbitalTierFilter;
      const isAll = !targetTier || targetTier.toLowerCase() === 'all';
      if (currentStageScene !== 'WELCOME') {
        drawShowOrchestrator.returnToStandby();
      }
      stageSync.setOrbitalShowcaseTierFilter(isAll ? null : targetTier, {
        showOrbitalSlide: true,
      });
      const matched = orbitalShowcaseTierOptions.find(
        (opt) => opt.code.trim().toLowerCase() === targetTier.toLowerCase()
      );
      const label = isAll ? 'Semua Hadiah' : (matched?.label ?? formatTierLabel(targetTier));
      appendLog(
        'Tampilkan 3D Orbital Showcase',
        `Projector menampilkan 3D Orbit — ${label}`,
        'info'
      );
      showToast(`3D Orbital Showcase aktif: ${label}`);
    },
    [
      activeOrbitalTierFilter,
      appendLog,
      currentStageScene,
      orbitalShowcaseTierOptions,
      showToast,
    ]
  );

  const handleRequestShowOrbitalShowcase = useCallback(() => {
    if (isRollingNow && !isStagePaused) {
      setConfirmState({
        title: 'Interrupt Active Draw for "3D Orbital Showcase"?',
        description:
          'An automated draw presentation is currently running on the stage display. Switching to 3D Orbital Showcase now will interrupt the active animation sequence. Do you want to proceed?',
        confirmLabel: 'Tampilkan 3D Orbit',
        variant: 'warning',
        onConfirm: () => {
          setConfirmState(null);
          commitShowOrbitalShowcase();
        },
      });
      return;
    }
    commitShowOrbitalShowcase();
  }, [commitShowOrbitalShowcase, isRollingNow, isStagePaused]);

  const handleRequestScreenSwitch = useCallback(
    (targetScene: CanonicalStageScene, label: string) => {
      if (isRollingNow && !isStagePaused && targetScene !== currentStageScene) {
        setConfirmState({
          title: `Interrupt Active Draw for "${label}"?`,
          description:
            'An automated draw presentation is currently running on the stage display. Switching screens now will interrupt the active animation sequence. Do you want to proceed?',
          confirmLabel: `Switch to ${label}`,
          variant: 'warning',
          onConfirm: () => {
            setConfirmState(null);
            commitScreenSwitch(targetScene, label);
          },
        });
        return;
      }
      commitScreenSwitch(targetScene, label);
    },
    [commitScreenSwitch, currentStageScene, isRollingNow, isStagePaused]
  );

  // =========================================================================
  // Primary Automated Show Workflow: Prepare Draw & Start Draw
  // =========================================================================

  const executePrepareDraw = useCallback(() => {
    if (!selectedPrize) {
      showToast('Select a prize first before preparing draw');
      return;
    }

    drawShowOrchestrator.prepareDraw({
      prize: selectedPrize,
      poolSize: eligiblePoolCount,
      sampleBibs,
      drawMode,
      multiDrawQuantity,
    });

    appendLog(
      'Prize Preview prepared',
      `${selectedPrize.name} (${formatTierLabel(selectedPrize.prize_tier)}) — Ready to Start Draw`,
      'info'
    );
    showToast(`Prize Preview prepared: ${selectedPrize.name}`);
  }, [appendLog, drawMode, eligiblePoolCount, multiDrawQuantity, sampleBibs, selectedPrize, showToast]);

  const handlePrepareDrawClick = useCallback(() => {
    if (isRollingNow) {
      setConfirmState({
        title: 'Reset Active Show to Prize Preview?',
        description:
          'An automated draw presentation is currently running. Preparing a new Prize Preview will stop the current presentation (any confirmed winners remain saved). Continue?',
        confirmLabel: 'Prepare Prize Preview',
        variant: 'warning',
        onConfirm: () => {
          setConfirmState(null);
          executePrepareDraw();
        },
      });
      return;
    }
    executePrepareDraw();
  }, [executePrepareDraw, isRollingNow]);

  const handleStartDraw = useCallback(async () => {
    if (!selectedPrize) {
      showToast('Select an active prize before starting draw');
      return;
    }
    if (selectedPrize.remaining_quantity <= 0) {
      showToast(`"${selectedPrize.name}" has 0 remaining quantity`);
      return;
    }
    if (eligiblePoolCount <= 0) {
      showToast('No eligible participants remaining in pool');
      return;
    }
    if (isExecutingDraw || orchestratorSnap.isRunning) {
      showToast('Automated draw show is already in progress');
      return;
    }

    setIsExecutingDraw(true);
    setPendingRecords([]);
    try {
      const drawnRecords = await drawShowOrchestrator.startAutomatedDraw({
        prize: selectedPrize,
        drawMode,
        multiDrawQuantity,
        poolSize: eligiblePoolCount,
        sampleBibs,
        onDataUpdated: async () => {
          await loadData();
          onDataChanged?.();
        },
        onPhaseChange: (phaseState, detail) => {
          appendLog(
            `Show Phase: ${phaseState.replace(/_/g, ' ')}`,
            detail,
            phaseState === 'CELEBRATION' && isGrandPrizeSelected
              ? 'gold'
              : phaseState === 'COMPLETED'
                ? 'success'
                : 'info'
          );
        },
      });

      setPendingRecords(drawnRecords);
      showToast('Pemenang tampil di panggung — dipanggil MC (tekan Pemenang atau Lewati)');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Draw execution failed';
      appendLog('Draw failed', msg, 'warning');
    showToast(`Draw error: ${msg}`);
    } finally {
      setIsExecutingDraw(false);
    }
  }, [
    appendLog,
    drawMode,
    eligiblePoolCount,
    isExecutingDraw,
    isGrandPrizeSelected,
    loadData,
    multiDrawQuantity,
    onDataChanged,
    orchestratorSnap.isRunning,
    sampleBibs,
    selectedPrize,
    showToast,
  ]);

  // =========================================================================
  // MC Calling Verification ("Pemenang" -> Selamat Celebration | "Lewati")
  // =========================================================================

  const handleMcMarkWinner = useCallback(
    async (record: DrawRecord) => {
      const targetPrize = prizes.find((p) => p.id === record.prize_id) || selectedPrize;
      if (!targetPrize || isMcVerifying) return;
      setIsMcVerifying(true);
      try {
        const isCurrentBatch = activeMcRecords.some((r) => r.id === record.id);
        const updatedBatch = isCurrentBatch
          ? activeMcRecords.map((r) =>
              r.id === record.id
                ? { ...r, draw_status: 'confirmed' as const, call_status: 'confirmed' as const }
                : r
            )
          : [];
        const stillAwaitingInBatch = updatedBatch.some(
          (r) =>
            r.call_status !== 'skipped' &&
            (r.draw_status === 'pending_confirmation' || r.call_status !== 'confirmed')
        );

        if (!isCurrentBatch || !stillAwaitingInBatch) {
          const toCelebrate = isCurrentBatch
            ? updatedBatch.filter((r) => r.call_status !== 'skipped')
            : [record];
          await drawShowOrchestrator.confirmWinnersAndCelebrate({
            prize: targetPrize,
            recordsToConfirm: toCelebrate.map((r) =>
              r.id === record.id ? record : r
            ),
            poolSize: eligiblePoolCount,
            sampleBibs,
            onDataUpdated: async () => {
              await loadData();
              onDataChanged?.();
            },
            onPhaseChange: (phaseState, detail) => {
              appendLog(
                `Show Phase: ${phaseState.replace(/_/g, ' ')}`,
                detail,
                phaseState === 'CELEBRATION' ? 'gold' : 'success'
              );
            },
          });
          if (isCurrentBatch) {
            setPendingRecords(
              activeMcRecords.map((r) =>
                r.id === record.id
                  ? { ...r, draw_status: 'confirmed', call_status: 'confirmed' }
                  : r
              )
            );
          }
        } else {
          if (record.draw_status === 'pending_confirmation') {
            await StorageService.confirmWinner(record.id);
          } else if (record.call_status !== 'confirmed') {
            await StorageService.updateWinnerCallStatus(
              record.id,
              'confirmed',
              'Dikonfirmasi hadir saat pemanggilan MC di Control Room.'
            );
          }
          setPendingRecords(updatedBatch);
          await loadData();
          onDataChanged?.();
        }

        appendLog(
          'MC Verifikasi: Pemenang Hadir',
          `#${record.bib_number_snapshot} ${record.participant_name_snapshot} (${targetPrize.name})`,
          'success'
        );
        showToast(
          !isCurrentBatch || !stillAwaitingInBatch
            ? `Pemenang #${record.bib_number_snapshot} dikonfirmasi — layar kembali ke Standby.`
            : `Pemenang #${record.bib_number_snapshot} dikonfirmasi hadir — silakan lanjut verifikasi pemenang berikutnya.`,
          targetPrize.prize_tier === 'grand' ? 'gold' : 'info'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal mengonfirmasi pemenang';
        showToast(msg, 'error');
      } finally {
        setIsMcVerifying(false);
      }
    },
    [
      activeMcRecords,
      appendLog,
      eligiblePoolCount,
      isMcVerifying,
      loadData,
      onDataChanged,
      prizes,
      sampleBibs,
      selectedPrize,
      showToast,
    ]
  );

  const handleMcConfirmAllPresent = useCallback(async () => {
    const targetPrize = selectedPrize || prizes.find((p) => p.id === activeMcRecords[0]?.prize_id);
    if (!targetPrize || activeMcRecords.length === 0 || isMcVerifying) return;
    setIsMcVerifying(true);
    try {
      const presentRecords = activeMcRecords.filter((r) => r.call_status !== 'skipped');
      await drawShowOrchestrator.confirmWinnersAndCelebrate({
        prize: targetPrize,
        recordsToConfirm: presentRecords,
        poolSize: eligiblePoolCount,
        sampleBibs,
        onDataUpdated: async () => {
          await loadData();
          onDataChanged?.();
        },
        onPhaseChange: (phaseState, detail) => {
          appendLog(
            `Show Phase: ${phaseState.replace(/_/g, ' ')}`,
            detail,
            phaseState === 'CELEBRATION' ? 'gold' : 'success'
          );
        },
      });
      setPendingRecords((prev) =>
        prev.map((r) =>
          r.call_status === 'skipped'
            ? r
            : { ...r, draw_status: 'confirmed', call_status: 'confirmed' }
        )
      );
      appendLog(
        'MC Verifikasi: Semua Pemenang Hadir',
        `${presentRecords.length} pemenang dikonfirmasi & layar kembali ke Standby`,
        'success'
      );
      showToast(
        `Semua ${presentRecords.length} pemenang dikonfirmasi — layar kembali ke Standby!`,
        'gold'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengonfirmasi pemenang';
      showToast(msg, 'error');
    } finally {
      setIsMcVerifying(false);
    }
  }, [
    activeMcRecords,
    appendLog,
    eligiblePoolCount,
    isMcVerifying,
    loadData,
    onDataChanged,
    prizes,
    sampleBibs,
    selectedPrize,
    showToast,
  ]);

  const handleMcSkipWinner = useCallback(
    async (record: DrawRecord) => {
      const targetPrize = prizes.find((p) => p.id === record.prize_id) || selectedPrize;
      const reason = mcSkipReason.trim() || 'Peserta tidak hadir saat dipanggil MC';
      if (isMcVerifying) return;
      setIsMcVerifying(true);
      try {
        await StorageService.updateWinnerCallStatus(record.id, 'skipped', undefined, reason);

        let returnedToStandby = false;
        const isCurrentBatch = activeMcRecords.some((r) => r.id === record.id);
        if (isCurrentBatch) {
          const nextBatch = activeMcRecords.map((r) =>
            r.id === record.id
              ? { ...r, draw_status: 'confirmed' as const, call_status: 'skipped' as const }
              : r
          );
          setPendingRecords(nextBatch);
          const remainingActive = nextBatch.filter((r) => r.call_status !== 'skipped');
          const stillAwaiting = remainingActive.some(
            (r) => r.draw_status === 'pending_confirmation' || r.call_status !== 'confirmed'
          );

          if (targetPrize && remainingActive.length > 0 && !stillAwaiting) {
            await drawShowOrchestrator.confirmWinnersAndCelebrate({
              prize: targetPrize,
              recordsToConfirm: remainingActive,
              poolSize: eligiblePoolCount,
              sampleBibs,
              onDataUpdated: async () => {
                await loadData();
                onDataChanged?.();
              },
            });
            returnedToStandby = true;
          } else if (targetPrize) {
            drawShowOrchestrator.syncAfterWinnerSkipped({
              prize: targetPrize,
              remainingRecords: nextBatch,
              poolSize: eligiblePoolCount,
              sampleBibs,
            });
            returnedToStandby = remainingActive.length === 0;
            await loadData();
            onDataChanged?.();
          } else {
            await loadData();
            onDataChanged?.();
          }
        } else {
          await loadData();
          onDataChanged?.();
        }

        appendLog(
          'MC Verifikasi: Pemenang Dilewati',
          `#${record.bib_number_snapshot} ${record.participant_name_snapshot} (${reason})`,
          'warning'
        );
        showToast(
          returnedToStandby
            ? `#${record.bib_number_snapshot} dilewati (tidak hadir). Kuota hadiah tetap terjaga — layar kembali ke Standby.`
            : `#${record.bib_number_snapshot} dilewati (tidak hadir). Kuota hadiah tetap terjaga untuk undian ulang.`,
          'info'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal melewati pemenang';
        showToast(msg, 'error');
      } finally {
        setIsMcVerifying(false);
      }
    },
    [
      activeMcRecords,
      appendLog,
      eligiblePoolCount,
      isMcVerifying,
      loadData,
      mcSkipReason,
      onDataChanged,
      prizes,
      sampleBibs,
      selectedPrize,
      showToast,
    ]
  );

  // =========================================================================
  // Safety & Emergency Controls
  // =========================================================================

  const handlePauseAnimation = useCallback(() => {
    drawShowOrchestrator.pause();
    appendLog('Show paused', formatSceneDisplayName(currentStageScene), 'warning');
    showToast('Automated show paused');
  }, [appendLog, currentStageScene, showToast]);

  const handleResumeAnimation = useCallback(() => {
    drawShowOrchestrator.resume();
    appendLog('Show resumed', formatSceneDisplayName(currentStageScene), 'info');
    showToast('Automated show resumed');
  }, [appendLog, currentStageScene, showToast]);

  const handleEmergencyStop = useCallback(() => {
    drawShowOrchestrator.emergencyStop();
    appendLog(
      'Emergency Stop activated',
      'All animations halted and projector returned to Standby Screen',
      'warning'
    );
    showToast('Emergency Stop: Returned to Standby Screen');
  }, [appendLog, showToast]);

  const handleSkipCurrentPhase = useCallback(() => {
    drawShowOrchestrator.skipCurrentPhase();
    appendLog('Skipped current phase', 'Advanced orchestrator to next phase', 'info');
    showToast('Skipped to next show phase');
  }, [appendLog, showToast]);

  // =========================================================================
  // Manual Overrides & Replay Controls (Strictly Visual — Never Re-Draws)
  // =========================================================================

  const handleReplayPresentation = useCallback(() => {
    if (!selectedPrize || existingCandidates.length === 0) {
      showToast('No existing winner records available to replay');
      return;
    }
    void drawShowOrchestrator.restartCurrentPresentation({
      prize: selectedPrize,
      candidates: existingCandidates,
      poolSize: eligiblePoolCount,
      sampleBibs,
      onPhaseChange: (phaseState, detail) => {
        appendLog(`Replay Phase: ${phaseState.replace(/_/g, ' ')}`, detail, 'info');
      },
    });
    showToast(`Replaying full presentation for ${existingCandidates.length} winner(s)`);
  }, [appendLog, eligiblePoolCount, existingCandidates, sampleBibs, selectedPrize, showToast]);

  const handleReplaySinglePhase = useCallback(
    (
      phase:
        | 'PRIZE_SHOWCASE'
        | 'BOX_ENTRANCE'
        | 'BOX_OPENING'
        | 'NUMBER_ROLLING'
        | 'WINNER_REVEAL'
        | 'CELEBRATION',
      label: string
    ) => {
      drawShowOrchestrator.replayPhase(phase, selectedPrize, existingCandidates);
      appendLog(`Manual Override: ${label}`, selectedPrize?.name || 'Stage', 'info');
      showToast(label);
    },
    [appendLog, existingCandidates, selectedPrize, showToast]
  );

  // =========================================================================
  // Winner Display Controls (Secondary Override Drawer)
  // =========================================================================

  const handleShowCurrentWinner = useCallback(() => {
    if (existingCandidates.length === 0) {
      showToast('No winner available for current prize');
      return;
    }
    const primary = existingCandidates[0];
    const targetPrize = selectedPrize || stageState.prize;
    stageSync.publish('WINNER_CONFIRMED', {
      prize: targetPrize,
      upcomingPrize: targetPrize,
      winner: primary,
      winners: [primary],
      multiWinnersQueue: [primary],
      totalMultiWinners: 1,
      isPreviewSimulation: false,
      isPaused: false,
      orchestratorState: 'COMPLETED',
    });
    appendLog('Show Current Winner', `#${primary.bibNumber} — ${primary.participantName}`, 'info');
    showToast(`Showing Winner #${primary.bibNumber}`);
  }, [appendLog, existingCandidates, selectedPrize, showToast, stageState.prize]);

  const handleShowAllMultiWinners = useCallback(() => {
    if (!selectedPrize) return;
    const allForPrize = drawHistory
      .filter((d) => d.prize_id === selectedPrize.id && d.draw_status !== 'invalidated')
      .slice(0, 9);
    const list =
      existingCandidates.length > 1
        ? existingCandidates
        : allForPrize.map((r) => recordToWinningCandidate(r, allForPrize.length));

    if (list.length === 0) {
      showToast('No winners recorded for this prize yet');
      return;
    }

    stageSync.publish('WINNER_CONFIRMED', {
      prize: selectedPrize,
      upcomingPrize: selectedPrize,
      winner: list[0],
      winners: list,
      multiWinnersQueue: list,
      totalMultiWinners: list.length,
      isPreviewSimulation: false,
      isPaused: false,
      orchestratorState: 'COMPLETED',
    });
    appendLog(
      'Show All Multiple Draw Winners',
      `Displaying ${list.length} winner cards in centered 3-per-row grid`,
      'info'
    );
    showToast(`Displaying ${list.length} winner card(s) on stage`);
  }, [appendLog, drawHistory, existingCandidates, selectedPrize, showToast]);

  const handleClearWinnerDisplay = useCallback(() => {
    setConfirmState({
      title: 'Clear Winner Display on Stage?',
      description:
        'This will clear the winner card overlay from the projector and return the stage to Prize Preview (or Standby). Confirmed winners in the database are never deleted.',
      confirmLabel: 'Clear Stage Display',
      variant: 'warning',
      onConfirm: () => {
        setConfirmState(null);
        if (selectedPrize) {
          executePrepareDraw();
        } else {
          drawShowOrchestrator.returnToStandby();
        }
        appendLog('Clear Winner Display', 'Stage winner cards cleared from display', 'warning');
        showToast('Winner display cleared from stage');
      },
    });
  }, [appendLog, executePrepareDraw, selectedPrize, showToast]);

  // =========================================================================
  // Celebration & Effect Controls (Non-Destructive — Never Re-Triggers Scene!)
  // =========================================================================

  const handleTriggerConfetti = useCallback(() => {
    stageSync.triggerCelebrationAction('confetti');
    appendLog('Trigger Confetti', 'Live confetti burst dispatched without resetting stage', 'info');
    showToast('Confetti burst triggered');
  }, [appendLog, showToast]);

  const handleTriggerGrandCelebration = useCallback(() => {
    stageSync.triggerCelebrationAction('grand-celebration');
    appendLog(
      'Grand Prize Celebration',
      'Multi-wave gold & champagne celebration dispatched',
      'gold'
    );
    showToast('Grand Prize multi-wave celebration triggered');
  }, [appendLog, showToast]);

  const handleResetCelebration = useCallback(() => {
    stageSync.triggerCelebrationAction('reset-celebration');
    appendLog('Reset Celebration Effects', 'Active celebration overlays reset', 'info');
    showToast('Celebration effects reset');
  }, [appendLog, showToast]);

  const handleMonitorCelebrateClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!isMonitorCelebrateReady) {
        return;
      }
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('button, a, input, select, [data-monitor-control="true"]')) {
        return;
      }
      if (!isProjectorLive) {
        const errorMessage =
          'Projector disconnected — connect the Stage Projector before triggering live celebration';
        setMonitorError(errorMessage);
        appendLog(
          'Interactive Monitor Error',
          'Cannot trigger confetti burst while Stage Projector is disconnected',
          'warning'
        );
        showToast(errorMessage, 'error');
        return;
      }

      const now = Date.now();
      if (now - celebrateCooldownRef.current < 350) {
        return;
      }
      celebrateCooldownRef.current = now;
      setMonitorError(null);

      const container = previewContainerRef.current ?? e.currentTarget;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }
      const rawX = (e.clientX - rect.left) / rect.width;
      const rawY = (e.clientY - rect.top) / rect.height;
      const normX = Math.max(0.02, Math.min(0.98, Number(rawX.toFixed(4))));
      const normY = Math.max(0.02, Math.min(0.98, Number(rawY.toFixed(4))));

      const action = isStageGrandActive ? 'grand-celebration' : 'confetti';
      stageSync.triggerCelebrationAction(action, {
        celebrationOrigin: { x: normX, y: normY },
        celebrationIsGrand: isStageGrandActive,
      });

      setMonitorClickFeedback({
        id: now,
        xPct: normX * 100,
        yPct: normY * 100,
        isGrand: isStageGrandActive,
      });

      appendLog(
        isStageGrandActive ? 'Interactive Grand Celebration' : 'Interactive Confetti Burst',
        `Triggered at (${Math.round(normX * 100)}%, ${Math.round(normY * 100)}%) from Live Stage Monitor`,
        isStageGrandActive ? 'gold' : 'info'
      );
    },
    [appendLog, isMonitorCelebrateReady, isProjectorLive, isStageGrandActive, showToast]
  );

  const handleToggleEffectOverride = useCallback(
    (key: keyof StageLiveEffectOverrides, currentValue: boolean, label: string) => {
      const nextVal = !currentValue;
      stageSync.publishLiveEffectOverrides({ [key]: nextVal });
      appendLog(`${label}: ${nextVal ? 'ON' : 'OFF'}`, 'Real-time stage effect updated', 'info');
      showToast(`${label} ${nextVal ? 'enabled' : 'disabled'}`);
    },
    [appendLog, showToast]
  );

  // =========================================================================
  // Final Ceremony Controls
  // =========================================================================

  const filteredCeremonyWinners = useMemo(() => {
    if (ceremonyTierFilter === 'all') return confirmedWinners;
    const prizeTierMap = new Map(prizes.map((p) => [p.id, p.prize_tier || 'lucky']));
    return confirmedWinners.filter((w) => prizeTierMap.get(w.prize_id) === ceremonyTierFilter);
  }, [ceremonyTierFilter, confirmedWinners, prizes]);

  const handleOpenFinalCeremony = useCallback(() => {
    handleRequestScreenSwitch('FINAL_CELEBRATION', 'Final Ceremony');
  }, [handleRequestScreenSwitch]);

  const handleReplayFinalCeremonyEntrance = useCallback(() => {
    stageSync.triggerCelebrationAction('final-ceremony-entrance', {
      scene: 'FINAL_CELEBRATION',
      isPaused: false,
    });
    appendLog('Final Ceremony Entrance', 'Replayed Final Ceremony grand entrance', 'gold');
    showToast('Final Ceremony entrance replayed');
  }, [appendLog, showToast]);

  // =========================================================================
  // Audio Controls
  // =========================================================================

  const handleToggleMasterAudio = useCallback(async () => {
    const nextEnabled = !liveEffects.masterAudioEnabled;
    stageSync.publishLiveEffectOverrides({ masterAudioEnabled: nextEnabled });
    if (drawSettings) {
      const updated = { ...drawSettings, sound_enabled: nextEnabled };
      setDrawSettings(updated);
      await StorageService.updateSettings(updated);
    }
    appendLog(`Master Audio ${nextEnabled ? 'ON' : 'OFF'}`, 'Broadcast audio state updated', 'info');
  }, [appendLog, drawSettings, liveEffects.masterAudioEnabled]);

  const handleMasterVolumeChange = useCallback(
    async (nextVolume: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(nextVolume)));
      stageSync.publishLiveEffectOverrides({ masterVolume: clamped });
      soundEngine.setVolumes(drawSettings?.bgm_volume ?? 0.65, clamped / 100);
      if (drawSettings) {
        const updated = { ...drawSettings, sfx_volume: Number((clamped / 100).toFixed(2)) };
        setDrawSettings(updated);
        await StorageService.updateSettings(updated);
      }
    },
    [drawSettings]
  );

  const handleToggleSfx = useCallback(() => {
    const nextSfx = !liveEffects.sfxEnabled;
    stageSync.publishLiveEffectOverrides({ sfxEnabled: nextSfx });
    appendLog(`SFX ${nextSfx ? 'ON' : 'OFF'}`, 'Stage sound effects toggled', 'info');
  }, [appendLog, liveEffects.sfxEnabled]);

  const handleToggleGrandPrizeAudio = useCallback(() => {
    const nextGpAudio = !liveEffects.grandPrizeAudioEnabled;
    stageSync.publishLiveEffectOverrides({ grandPrizeAudioEnabled: nextGpAudio });
    stageSync.publishGrandPrizeExperienceSettings({ soundEnabled: nextGpAudio });
    appendLog(
      `Grand Prize Audio ${nextGpAudio ? 'ON' : 'OFF'}`,
      'Grand Prize fanfare & celebration audio updated',
      'gold'
    );
  }, [appendLog, liveEffects.grandPrizeAudioEnabled]);

  const handleSelectAnimationPreset = useCallback(
    async (presetId: DrawAnimationPresetId) => {
      const meta = getDrawAnimationPresetMeta(presetId);
      const updatedAnim = stageSync.publishAnimationSettings({
        ...animationSettings,
        animationPreset: presetId,
      });
      setAnimationSettings(updatedAnim);

      // Synchronize the new preset snapshot to the Stage Screen immediately when not in active BOX_ANIMATION
      const curSnap = stageSync.getSnapshot();
      if (curSnap.scene !== 'BOX_ANIMATION') {
        stageSync.publish(curSnap.scene, {
          animationSettingsSnapshot: updatedAnim,
        });
      }

      try {
        const baseSettings = drawSettings ?? (await StorageService.getSettings());
        const nextDrawSettings = {
          ...baseSettings,
          animation_settings: updatedAnim,
        };
        setDrawSettings(nextDrawSettings);
        await StorageService.updateSettings(nextDrawSettings);
      } catch {
        // Local stageSync is already updated if offline
      }

      appendLog(
        `Draw Animation Preset: ${meta.name}`,
        `Applied Preset ${meta.code} (${meta.motionSignature}) for Open Box & Reveal`,
        'info'
      );
      showToast(`Animation style applied: Preset ${meta.code} — ${meta.name}`);
    },
    [animationSettings, appendLog, drawSettings, showToast]
  );

  const handleToggleMuteProjector = useCallback(() => {
    const nextMuted = !liveEffects.audioMuted;
    stageSync.publishLiveEffectOverrides({ audioMuted: nextMuted });
    appendLog(
      nextMuted ? 'Projector Display Muted' : 'Projector Display Unmuted',
      'Live projector audio output toggled',
      nextMuted ? 'warning' : 'info'
    );
    showToast(nextMuted ? 'Projector audio muted' : 'Projector audio unmuted');
  }, [appendLog, liveEffects.audioMuted, showToast]);

  // =========================================================================
  // Keyboard Shortcuts (Space, S, R, C, F, Esc)
  // =========================================================================

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (isStagePaused) {
          handleResumeAnimation();
        } else {
          handlePauseAnimation();
        }
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        if (!orchestratorSnap.isRunning && !isExecutingDraw) {
          void handleStartDraw();
        }
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleReplayPresentation();
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        handleTriggerConfetti();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        setIsFullscreenPreview((prev) => !prev);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (isFullscreenPreview) {
          setIsFullscreenPreview(false);
        } else if (confirmState) {
          setConfirmState(null);
        } else {
          handleRequestScreenSwitch('WELCOME', 'Standby Screen');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    confirmState,
    handlePauseAnimation,
    handleReplayPresentation,
    handleRequestScreenSwitch,
    handleResumeAnimation,
    handleStartDraw,
    handleTriggerConfetti,
    isExecutingDraw,
    isFullscreenPreview,
    isStagePaused,
    orchestratorSnap.isRunning,
  ]);

  // Derived Connection Status indicator
  const connectionStatus = useMemo(() => {
    if (projectorSnap.errorMessage) {
      return {
        label: 'Error',
        tone: 'danger' as BadgeTone,
        dotColor: '#ef4444',
        icon: <AlertTriangle size={14} />,
      };
    }
    if (projectorSnap.state === 'launching' || projectorSnap.state === 'closing' || isSyncingProjector) {
      return {
        label: 'Synchronizing',
        tone: 'gold' as BadgeTone,
        dotColor: '#f59e0b',
        icon: <RefreshCw size={14} className="spin" />,
      };
    }
    if (!isProjectorLive && wsStatus.state === 'connecting') {
      return {
        label: 'Connecting',
        tone: 'blue' as BadgeTone,
        dotColor: '#38bdf8',
        icon: <RefreshCw size={14} className="spin" />,
      };
    }
    if (isProjectorConnected || projectorSnap.state === 'connected') {
      return {
        label: 'Connected',
        tone: 'green' as BadgeTone,
        dotColor: '#10b981',
        icon: <Wifi size={14} />,
      };
    }
    return {
      label: 'Disconnected',
      tone: 'neutral' as BadgeTone,
      dotColor: '#94a3b8',
      icon: <WifiOff size={14} />,
    };
  }, [
    isProjectorConnected,
    isProjectorLive,
    isSyncingProjector,
    projectorSnap.errorMessage,
    projectorSnap.state,
    wsStatus.state,
  ]);

  const displayedWinnersCount = useMemo(() => {
    if (currentStageScene === 'FINAL_CELEBRATION') {
      return filteredCeremonyWinners.length;
    }
    if (
      currentStageScene === 'NUMBER_SELECTION' ||
      currentStageScene === 'WINNER_REVEAL' ||
      currentStageScene === 'WINNER_CONFIRMED'
    ) {
      return Math.max(1, currentStageWinners.length);
    }
    return 0;
  }, [currentStageScene, currentStageWinners.length, filteredCeremonyWinners.length]);

  const effectiveAnimationSettings = useMemo<DrawAnimationSettings>(() => {
    const base = sanitizeAnimationSettings(
      ACTIVE_ROLLING_SCENES.has(currentStageScene) && stageState.animationSettingsSnapshot
        ? stageState.animationSettingsSnapshot
        : animationSettings
    );
    return {
      ...base,
      grandPrizeExperience: grandPrizeSettings,
    };
  }, [currentStageScene, stageState.animationSettingsSnapshot, animationSettings, grandPrizeSettings]);

  const resolvedStageBranding = useMemo(
    () => sanitizeStageBranding(animationSettings),
    [animationSettings]
  );

  const previewSampleBibs = useMemo(
    () => (stageState.sampleBibs?.length ? stageState.sampleBibs : sampleBibs),
    [stageState.sampleBibs, sampleBibs]
  );

  const isStandbyActive = currentStageScene === 'WELCOME';
  const isPrizePreviewActive =
    currentStageScene === 'DRAW_PREPARATION' || currentStageScene === 'READY';
  const isFinalCeremonyActive = currentStageScene === 'FINAL_CELEBRATION';

  const startDrawLabel = orchestratorSnap.startDrawButtonLabel;

  return (
    <div
      className="control-room-console"
      data-testid="control-room-page"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        paddingBottom: '28px',
        color: '#f8fafc',
      }}
    >
      {/* Status Toast Banner */}
      {statusToast && (
        <div
          role={statusToastTone === 'error' ? 'alert' : 'status'}
          aria-live={statusToastTone === 'error' ? 'assertive' : 'polite'}
          data-testid="control-room-status-toast"
          data-toast-tone={statusToastTone}
          style={{
            position: 'fixed',
            bottom: '22px',
            right: '24px',
            zIndex: 90,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '10px 18px',
            borderRadius: '999px',
            background:
              statusToastTone === 'error'
                ? 'linear-gradient(135deg, rgba(69, 10, 10, 0.97), rgba(153, 27, 27, 0.94))'
                : statusToastTone === 'gold'
                  ? 'linear-gradient(135deg, rgba(42, 26, 4, 0.97), rgba(146, 64, 14, 0.94))'
                  : 'linear-gradient(135deg, rgba(4, 15, 34, 0.96), rgba(0, 91, 172, 0.92))',
            border:
              statusToastTone === 'error'
                ? '1px solid rgba(248, 113, 113, 0.65)'
                : statusToastTone === 'gold'
                  ? '1px solid rgba(251, 191, 36, 0.55)'
                  : '1px solid rgba(56, 189, 248, 0.45)',
            boxShadow: '0 14px 34px rgba(0, 0, 0, 0.55)',
            color: '#f8fafc',
            fontSize: '0.84rem',
            fontWeight: 700,
          }}
        >
          {statusToastTone === 'error' ? (
            <AlertTriangle size={15} style={{ color: '#f87171', flexShrink: 0 }} />
          ) : (
            <Sparkles
              size={15}
              style={{ color: statusToastTone === 'gold' ? '#fbbf24' : '#38bdf8', flexShrink: 0 }}
            />
          )}
          <span>{statusToast}</span>
        </div>
      )}

      {/* =====================================================================
          A. UNIFIED STAGE-THEMED TOP PRODUCTION HEADER
         ===================================================================== */}
      <section
        data-testid="control-room-projector-status"
        data-connection-state={connectionStatus.label.toLowerCase()}
        style={{
          background: isGrandPrizeSelected
            ? 'linear-gradient(135deg, rgba(9, 22, 46, 0.96) 0%, rgba(28, 22, 12, 0.94) 55%, rgba(6, 18, 38, 0.97) 100%)'
            : 'linear-gradient(135deg, rgba(4, 15, 33, 0.97) 0%, rgba(7, 30, 62, 0.94) 55%, rgba(4, 24, 44, 0.97) 100%)',
          border: isGrandPrizeSelected
            ? '1px solid rgba(245, 185, 66, 0.42)'
            : '1px solid rgba(56, 189, 248, 0.25)',
          borderRadius: '16px',
          padding: '16px 20px',
          boxShadow: '0 16px 40px rgba(2, 8, 23, 0.55)',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {/* Top Row: Event Branding + Quick Screen Mode Switcher */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '14px',
            marginBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '12px',
                background: isGrandPrizeSelected
                  ? 'linear-gradient(135deg, rgba(245, 185, 66, 0.24), rgba(217, 119, 6, 0.14))'
                  : 'linear-gradient(135deg, rgba(0, 91, 172, 0.45), rgba(32, 184, 160, 0.25))',
                border: isGrandPrizeSelected
                  ? '1px solid rgba(245, 185, 66, 0.5)'
                  : '1px solid rgba(56, 189, 248, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: isGrandPrizeSelected ? '#fbbf24' : '#38bdf8',
                boxShadow: '0 8px 20px rgba(0, 0, 0, 0.35)',
              }}
            >
              <Radio size={22} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span
                  style={{
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    letterSpacing: '0.14em',
                    textTransform: 'uppercase',
                    color: '#38bdf8',
                  }}
                >
                  BCA × CitraLand Marathon 2026
                </span>
                <span style={{ color: 'rgba(148, 163, 184, 0.4)' }}>•</span>
                <span
                  data-testid="control-room-projector-status-badge"
                  data-connection-state={connectionStatus.label.toLowerCase()}
                >
                  <Badge tone={connectionStatus.tone}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      {connectionStatus.icon}
                      Projector: {connectionStatus.label}
                    </span>
                  </Badge>
                </span>
                {isGrandPrizeSelected && (
                  <Badge tone="gold">
                    <Sparkles size={11} style={{ marginRight: 4 }} />
                    GRAND PRIZE EXCLUSIVE THEME
                  </Badge>
                )}
              </div>
              <h2
                style={{
                  margin: '3px 0 0',
                  fontSize: '1.22rem',
                  fontWeight: 800,
                  color: '#f8fafc',
                  letterSpacing: '-0.01em',
                }}
              >
                Control Room — Live Show Production Console
              </h2>
            </div>
          </div>

          {/* Primary Screen Mode Switcher (Standby Screen <-> Prize Preview <-> Final Ceremony) */}
          <div
            data-testid="control-room-display-controls"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
              background: 'rgba(2, 8, 20, 0.65)',
              padding: '5px',
              borderRadius: '12px',
              border: '1px solid rgba(148, 163, 184, 0.18)',
            }}
          >
            <button
              type="button"
              onClick={() => handleRequestScreenSwitch('WELCOME', 'Standby Screen')}
              data-testid="control-room-screen-WELCOME"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '7px 14px',
                borderRadius: '8px',
                border: isStandbyActive
                  ? '1px solid rgba(56, 189, 248, 0.65)'
                  : '1px solid transparent',
                background: isStandbyActive
                  ? 'linear-gradient(135deg, rgba(0, 91, 172, 0.72), rgba(32, 184, 160, 0.38))'
                  : 'transparent',
                color: isStandbyActive ? '#ffffff' : '#94a3b8',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Monitor size={14} />
              Standby Screen
            </button>
            <button
              type="button"
              onClick={() => handleRequestScreenSwitch('DRAW_PREPARATION', 'Prize Preview')}
              data-testid="control-room-screen-DRAW_PREPARATION"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '7px 14px',
                borderRadius: '8px',
                border: isPrizePreviewActive
                  ? '1px solid rgba(56, 189, 248, 0.65)'
                  : '1px solid transparent',
                background: isPrizePreviewActive
                  ? 'linear-gradient(135deg, rgba(0, 91, 172, 0.72), rgba(32, 184, 160, 0.38))'
                  : 'transparent',
                color: isPrizePreviewActive ? '#ffffff' : '#94a3b8',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Eye size={14} />
              Prize Preview
            </button>
            <button
              type="button"
              onClick={() => handleRequestScreenSwitch('FINAL_CELEBRATION', 'Final Ceremony')}
              data-testid="control-room-screen-THANK_YOU"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '7px 14px',
                borderRadius: '8px',
                border: isFinalCeremonyActive
                  ? '1px solid rgba(245, 185, 66, 0.65)'
                  : '1px solid transparent',
                background: isFinalCeremonyActive
                  ? 'linear-gradient(135deg, rgba(245, 185, 66, 0.32), rgba(180, 83, 9, 0.28))'
                  : 'transparent',
                color: isFinalCeremonyActive ? '#fef3c7' : '#94a3b8',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Award size={14} />
              Final Ceremony
            </button>
          </div>
        </div>

        {/* Status Metrics Strip */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
            gap: '10px',
          }}
        >
          <div
            style={{
              background: 'rgba(4, 12, 26, 0.68)',
              border: '1px solid rgba(148, 163, 184, 0.14)',
              borderRadius: '11px',
              padding: '10px 13px',
            }}
          >
            <div
              style={{
                fontSize: '0.66rem',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                color: '#94a3b8',
              }}
            >
              Displayed Screen
            </div>
            <div
              data-testid="control-room-displayed-screen"
              style={{
                fontSize: '0.9rem',
                fontWeight: 800,
                color: '#38bdf8',
                marginTop: '3px',
              }}
            >
              {formatSceneDisplayName(currentStageScene)}
            </div>
          </div>

          <div
            style={{
              background: 'rgba(4, 12, 26, 0.68)',
              border: '1px solid rgba(148, 163, 184, 0.14)',
              borderRadius: '11px',
              padding: '10px 13px',
            }}
          >
            <div
              style={{
                fontSize: '0.66rem',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                color: '#94a3b8',
              }}
            >
              Active Prize
            </div>
            <div
              data-testid="control-room-active-prize"
              style={{
                fontSize: '0.9rem',
                fontWeight: 800,
                color: isGrandPrizeSelected ? '#fbbf24' : '#f8fafc',
                marginTop: '3px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {selectedPrize ? selectedPrize.name : 'None Selected'}
            </div>
          </div>

          <div
            style={{
              background: 'rgba(4, 12, 26, 0.68)',
              border: '1px solid rgba(148, 163, 184, 0.14)',
              borderRadius: '11px',
              padding: '10px 13px',
            }}
          >
            <div
              style={{
                fontSize: '0.66rem',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                color: '#94a3b8',
              }}
            >
              Presentation State
            </div>
            <div
              data-testid="control-room-animation-state"
              style={{
                fontSize: '0.88rem',
                fontWeight: 800,
                color: isStagePaused
                  ? '#f59e0b'
                  : orchestratorSnap.isRunning
                    ? '#38bdf8'
                    : '#10b981',
                marginTop: '3px',
              }}
            >
              {formatOrchestratorStateLabel(
                orchestratorSnap.state,
                currentStageScene,
                isStagePaused
              )}
            </div>
          </div>

          <div
            style={{
              background: 'rgba(4, 12, 26, 0.68)',
              border: '1px solid rgba(148, 163, 184, 0.14)',
              borderRadius: '11px',
              padding: '10px 13px',
            }}
          >
            <div
              style={{
                fontSize: '0.66rem',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                color: '#94a3b8',
              }}
            >
              Active Draw / Winners On Screen
            </div>
            <div
              data-testid="control-room-winners-displayed"
              style={{
                fontSize: '0.88rem',
                fontWeight: 800,
                color: '#f8fafc',
                marginTop: '3px',
              }}
            >
              {drawMode === 'multiple' ? `Multi (${multiDrawQuantity})` : 'Single (1)'} •{' '}
              {displayedWinnersCount} Displayed
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          B. DEDICATED VISUAL SHOW TIMELINE BAR (8-STEP PIPELINE)
         ===================================================================== */}
      <section
        data-testid="control-room-show-timeline"
        style={{
          background: 'linear-gradient(180deg, rgba(6, 18, 38, 0.94), rgba(4, 12, 26, 0.96))',
          border: '1px solid rgba(56, 189, 248, 0.2)',
          borderRadius: '14px',
          padding: '12px 16px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '10px',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Activity size={14} style={{ color: '#38bdf8' }} />
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.1em',
                color: '#cbd5e1',
              }}
            >
              Automated Show Timeline
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '0.74rem' }}>
            <span style={{ color: '#10b981', fontWeight: 700 }}>✓ Completed</span>
            <span style={{ color: '#38bdf8', fontWeight: 700 }}>● Active Phase</span>
            <span style={{ color: '#64748b', fontWeight: 600 }}>○ Upcoming</span>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(8, minmax(95px, 1fr))',
            gap: '8px',
            overflowX: 'auto',
          }}
        >
          {orchestratorSnap.timelineSteps.map((step, idx) => {
            const isDone = step.status === 'completed';
            const isActive = step.status === 'active';
            return (
              <div
                key={step.id}
                data-testid={`timeline-step-${step.id}`}
                data-step-status={step.status}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  padding: '8px 10px',
                  borderRadius: '10px',
                  background: isActive
                    ? isGrandPrizeSelected
                      ? 'linear-gradient(135deg, rgba(245, 185, 66, 0.24), rgba(180, 83, 9, 0.16))'
                      : 'linear-gradient(135deg, rgba(0, 91, 172, 0.45), rgba(32, 184, 160, 0.22))'
                    : isDone
                      ? 'rgba(16, 185, 129, 0.1)'
                      : 'rgba(15, 23, 42, 0.55)',
                  border: isActive
                    ? isGrandPrizeSelected
                      ? '1px solid rgba(245, 185, 66, 0.65)'
                      : '1px solid rgba(56, 189, 248, 0.65)'
                    : isDone
                      ? '1px solid rgba(16, 185, 129, 0.35)'
                      : '1px solid rgba(148, 163, 184, 0.12)',
                  transition: 'all 0.2s ease',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    color: isActive
                      ? isGrandPrizeSelected
                        ? '#fbbf24'
                        : '#38bdf8'
                      : isDone
                        ? '#10b981'
                        : '#64748b',
                  }}
                >
                  <span>0{idx + 1}</span>
                  <span>{isDone ? '✓' : isActive ? '●' : '○'}</span>
                </div>
                <div
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    color: isActive || isDone ? '#f8fafc' : '#94a3b8',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {step.label}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          C. MAIN TWO-COLUMN PRODUCTION WORKSPACE
             LEFT: 16:9 Live Stage Preview + Projector Output Controls
             RIGHT: Active Draw Config + Automated Show Deck + Show Progress
         ===================================================================== */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))',
          gap: '16px',
          alignItems: 'start',
        }}
      >
        {/* LEFT COLUMN: Live Stage Preview */}
        <section
          data-testid="control-room-live-preview"
          style={{
            background: 'linear-gradient(165deg, rgba(4, 15, 33, 0.96), rgba(6, 20, 42, 0.96))',
            border: '1px solid rgba(56, 189, 248, 0.24)',
            borderRadius: '16px',
            padding: '16px',
            boxShadow: '0 14px 34px rgba(2, 8, 23, 0.5)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span
                  style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    background: connectionStatus.dotColor,
                    boxShadow: `0 0 8px ${connectionStatus.dotColor}`,
                  }}
                />
                <span
                  style={{
                    fontSize: '0.92rem',
                    fontWeight: 800,
                    color: '#f8fafc',
                  }}
                >
                  Live Stage Room Monitor (16:9)
                </span>
                <Badge tone="blue">{formatSceneDisplayName(currentStageScene)}</Badge>
              </div>
              <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '2px' }}>
                Real-time mirror of the 4K projector stage output
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <Button
                variant="primary"
                size="sm"
                leftIcon={<ExternalLink size={14} />}
                onClick={handleOpenProjector}
                data-testid="control-room-open-projector"
              >
                Open Projector
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<RefreshCw size={14} />}
                onClick={handleSyncProjector}
                data-testid="control-room-sync-projector"
              >
                Sync
              </Button>
              <Button
                variant="tertiary"
                size="sm"
                leftIcon={<XCircle size={14} />}
                onClick={handleCloseProjector}
                data-testid="control-room-close-projector"
              >
                Close
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={isFullscreenPreview ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                onClick={() => setIsFullscreenPreview((prev) => !prev)}
                data-testid="control-room-expand-preview"
              >
                {isFullscreenPreview ? 'Exit Fullscreen' : 'Fullscreen (F)'}
              </Button>
            </div>
          </div>

          {/* 16:9 Stage Preview Frame */}
          <div
            style={
              isFullscreenPreview
                ? {
                    position: 'fixed',
                    inset: '18px',
                    zIndex: 85,
                    background: '#020814',
                    borderRadius: '18px',
                    border: '2px solid rgba(56, 189, 248, 0.5)',
                    boxShadow: '0 24px 80px rgba(0, 0, 0, 0.88)',
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '16px',
                  }
                : {
                    position: 'relative',
                    width: '100%',
                    aspectRatio: '16 / 9',
                    borderRadius: '14px',
                    overflow: 'hidden',
                    background: '#030b18',
                    border: isGrandPrizeSelected
                      ? '1px solid rgba(245, 185, 66, 0.45)'
                      : '1px solid rgba(56, 189, 248, 0.3)',
                    boxShadow: 'inset 0 0 36px rgba(0, 0, 0, 0.65)',
                  }
            }
          >
            {isFullscreenPreview && (
              <div
                data-monitor-control="true"
                onClick={(e) => e.stopPropagation()}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Badge tone="blue">FULLSCREEN STAGE MONITOR</Badge>
                  <span style={{ color: '#e2e8f0', fontWeight: 700 }}>
                    {formatSceneDisplayName(currentStageScene)}
                  </span>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  data-monitor-control="true"
                  leftIcon={<Minimize2 size={14} />}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsFullscreenPreview(false);
                  }}
                >
                  Close Fullscreen (Esc)
                </Button>
              </div>
            )}

            <div
              ref={previewContainerRef}
              onClick={handleMonitorCelebrateClick}
              data-testid="control-room-monitor-interactive-surface"
              data-monitor-celebrate-ready={isMonitorCelebrateReady ? 'true' : 'false'}
              data-projector-connected={isProjectorLive ? 'true' : 'false'}
              data-connection-state={connectionStatus.label.toLowerCase()}
              className={
                isMonitorCelebrateReady && isProjectorLive
                  ? `cr-monitor-interactive-ready${isStageGrandActive ? ' is-grand' : ''}`
                  : undefined
              }
              title={
                isMonitorCelebrateReady
                  ? isProjectorLive
                    ? 'Click anywhere on the Live Stage Monitor to trigger confetti at that spot'
                    : 'Projector disconnected — connect the Stage Projector before triggering celebration'
                  : undefined
              }
              style={{
                position: 'relative',
                flex: 1,
                width: '100%',
                height: '100%',
                cursor: isMonitorCelebrateReady
                  ? isProjectorLive
                    ? 'pointer'
                    : 'not-allowed'
                  : 'default',
                transition: 'box-shadow 180ms ease',
              }}
            >
              <BcaStageDisplay
                isEmbeddedPreview
                enableAudioPreview={operatorMonitorAudio}
                overrideScale={previewScale}
                currentScene={currentStageScene}
                activePrize={stageState.upcomingPrize ?? stageState.prize ?? selectedPrize}
                prizes={prizes}
                poolSize={stageState.poolSize || eligiblePoolCount}
                countdown={stageState.countdown}
                drawNumber={stageState.drawNumber || 1}
                totalDrawsForPrize={stageState.totalDrawsForPrize || selectedPrize?.quantity || 1}
                completedDrawsForPrize={stageState.completedDrawsForPrize || 0}
                sampleBibs={previewSampleBibs}
                winner={stageState.winner}
                winners={stageState.winners ?? stageState.multiWinnersQueue}
                allConfirmedWinners={
                  currentStageScene === 'FINAL_CELEBRATION'
                    ? filteredCeremonyWinners
                    : confirmedWinners
                }
                animationSettings={effectiveAnimationSettings}
                brandingSettings={resolvedStageBranding}
                isPreviewSimulation={stageState.isPreviewSimulation}
                previewRunNonce={
                  stageState.replayNonce
                    ? stageState.replayNonce
                    : stageState.isPreviewSimulation
                      ? stageState.sequenceId
                      : 0
                }
                isPaused={isStagePaused}
                celebrationAction={stageState.celebrationAction}
                celebrationNonce={stageState.celebrationNonce}
                celebrationOrigin={stageState.celebrationOrigin ?? null}
                celebrationIsGrand={stageState.celebrationIsGrand}
                liveEffectOverrides={stageState.liveEffectOverrides}
                orbitalShowcaseTierFilter={stageState.orbitalShowcaseTierFilter ?? null}
              />

              {monitorClickFeedback && (
                <div
                  key={monitorClickFeedback.id}
                  data-testid="control-room-monitor-click-feedback"
                  className={`cr-monitor-click-ripple ${
                    monitorClickFeedback.isGrand ? 'is-grand' : 'is-standard'
                  }`}
                  style={{
                    left: `${monitorClickFeedback.xPct}%`,
                    top: `${monitorClickFeedback.yPct}%`,
                  }}
                />
              )}

              {isMonitorCelebrateReady && (
                <div
                  data-testid="control-room-monitor-celebrate-hint"
                  style={{
                    position: 'absolute',
                    left: '50%',
                    bottom: '10px',
                    transform: 'translateX(-50%)',
                    zIndex: 35,
                    pointerEvents: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    padding: '5px 12px',
                    borderRadius: '999px',
                    fontSize: '0.67rem',
                    fontWeight: 800,
                    letterSpacing: '0.09em',
                    textTransform: 'uppercase',
                    background: !isProjectorLive
                      ? 'rgba(127, 29, 29, 0.88)'
                      : isStageGrandActive
                        ? 'rgba(42, 26, 4, 0.86)'
                        : 'rgba(3, 18, 40, 0.84)',
                    border: !isProjectorLive
                      ? '1px solid rgba(248, 113, 113, 0.65)'
                      : isStageGrandActive
                        ? '1px solid rgba(251, 191, 36, 0.6)'
                        : '1px solid rgba(56, 189, 248, 0.5)',
                    color: !isProjectorLive
                      ? '#fecaca'
                      : isStageGrandActive
                        ? '#fde68a'
                        : '#bae6fd',
                    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {!isProjectorLive ? (
                    <>
                      <WifiOff size={12} style={{ color: '#f87171' }} />
                      <span>PROJECTOR DISCONNECTED — CELEBRATE LOCKED</span>
                    </>
                  ) : (
                    <>
                      <Sparkles
                        size={12}
                        style={{ color: isStageGrandActive ? '#fbbf24' : '#38bdf8' }}
                      />
                      <span>CLICK ANYWHERE TO CELEBRATE</span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {visibleMonitorError && (
            <div
              role="alert"
              data-testid="control-room-monitor-error"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '9px 12px',
                borderRadius: '10px',
                background: 'rgba(127, 29, 29, 0.42)',
                border: '1px solid rgba(248, 113, 113, 0.55)',
                color: '#fecaca',
                fontSize: '0.78rem',
                fontWeight: 700,
              }}
            >
              <AlertTriangle size={15} style={{ color: '#f87171', flexShrink: 0 }} />
              <span>{visibleMonitorError}</span>
            </div>
          )}

          {/* 3D Orbital Showcase Prize Grouping Filter Strip */}
          <div
            data-testid="control-room-orbital-showcase-controls"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              padding: '10px 12px',
              borderRadius: '10px',
              background: activeOrbitalTierMeta.isFiltered
                ? 'linear-gradient(135deg, rgba(0, 91, 172, 0.24), rgba(2, 8, 20, 0.85))'
                : 'rgba(2, 8, 20, 0.72)',
              border: activeOrbitalTierMeta.isFiltered
                ? '1px solid rgba(56, 189, 248, 0.45)'
                : '1px solid rgba(148, 163, 184, 0.18)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <Layers size={15} style={{ color: '#38bdf8', flexShrink: 0 }} />
              <span
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  color: '#f8fafc',
                }}
              >
                3D Orbital Showcase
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
                {activeOrbitalTierMeta.label} ({activeOrbitalTierMeta.count})
              </Badge>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <Select
                aria-label="Filter grup hadiah untuk 3D Orbital Showcase"
                data-testid="control-room-orbital-tier-filter"
                value={activeOrbitalTierFilter}
                onChange={(e) => handleChangeOrbitalShowcaseTier(e.target.value)}
                style={{ width: '210px' }}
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
                size="sm"
                leftIcon={<Eye size={14} />}
                onClick={handleRequestShowOrbitalShowcase}
                data-testid="control-room-show-orbital-showcase"
              >
                Tampilkan 3D Orbit
              </Button>

              {activeOrbitalTierMeta.isFiltered && (
                <Button
                  variant="tertiary"
                  size="sm"
                  onClick={() => handleChangeOrbitalShowcaseTier('all')}
                  data-testid="control-room-reset-orbital-tier"
                >
                  Semua
                </Button>
              )}
            </div>
          </div>

          {/* Bottom Preview Status Strip */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '8px',
              padding: '8px 12px',
              borderRadius: '10px',
              background: 'rgba(2, 8, 20, 0.6)',
              border: '1px solid rgba(148, 163, 184, 0.14)',
              fontSize: '0.75rem',
              color: '#94a3b8',
            }}
          >
            <span>
              Eligible Pool:{' '}
              <strong style={{ color: '#e2e8f0' }}>{eligiblePoolCount.toLocaleString()}</strong>{' '}
              runners
            </span>
            <span>
              Total Confirmed Winners:{' '}
              <strong style={{ color: '#10b981' }}>{confirmedWinners.length}</strong>
            </span>
            <span>
              Audio:{' '}
              <strong style={{ color: liveEffects.audioMuted ? '#f59e0b' : '#38bdf8' }}>
                {liveEffects.audioMuted ? 'Muted' : `${liveEffects.masterVolume ?? 80}%`}
              </strong>
            </span>
          </div>
        </section>

        {/* RIGHT COLUMN: MC Verification + Automated Draw Control Deck + Show Progress */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <ControlRoomMcVerificationPanel
            activeRecords={activeMcRecords}
            selectedPrizeName={selectedPrize?.name}
            skipReason={mcSkipReason}
            onChangeSkipReason={setMcSkipReason}
            isBusy={isMcVerifying || isExecutingDraw}
            onMarkWinnerPresent={(rec) => void handleMcMarkWinner(rec)}
            onConfirmAllPresent={() => void handleMcConfirmAllPresent()}
            onSkipWinner={(rec) => void handleMcSkipWinner(rec)}
          />

          {/* Active Draw Configuration & Primary Automated Show Controls */}
          <section
            data-testid="control-room-draw-panel"
            style={{
              background: isGrandPrizeSelected
                ? 'linear-gradient(160deg, rgba(14, 24, 46, 0.97), rgba(29, 21, 10, 0.94))'
                : 'linear-gradient(160deg, rgba(4, 15, 33, 0.97), rgba(7, 26, 54, 0.96))',
              border: isGrandPrizeSelected
                ? '1px solid rgba(245, 185, 66, 0.45)'
                : '1px solid rgba(56, 189, 248, 0.26)',
              borderRadius: '16px',
              padding: '18px',
              boxShadow: '0 14px 34px rgba(2, 8, 23, 0.5)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '14px',
                flexWrap: 'wrap',
                gap: '8px',
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 800, color: '#f8fafc' }}>
                  Active Draw & Automated Show Deck
                </h3>
                <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: '#94a3b8' }}>
                  Prepare the prize preview, then press Start Draw once for the full automated show
                </p>
              </div>
              {selectedPrize && (
                <Badge tone={getTierBadgeTone(selectedPrize.prize_tier)}>
                  {formatTierLabel(selectedPrize.prize_tier)}
                </Badge>
              )}
            </div>

            {/* Prize & Draw Mode Configuration Grid */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                gap: '12px',
                marginBottom: '14px',
              }}
            >
              <div>
                <label
                  htmlFor="control-room-prize-select"
                  style={{
                    display: 'block',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    color: '#94a3b8',
                    marginBottom: '6px',
                  }}
                >
                  Select Active Prize
                </label>
                <Select
                  id="control-room-prize-select"
                  data-testid="control-room-prize-select"
                  value={selectedPrize?.id || ''}
                  onChange={(e) => {
                    const nextPrize = prizes.find((p) => p.id === e.target.value) || null;
                    onSelectPreparedPrize(nextPrize);
                    if (nextPrize) {
                      appendLog(
                        'Prize selected',
                        `${nextPrize.name} (${formatTierLabel(nextPrize.prize_tier)})`,
                        nextPrize.prize_tier === 'grand' ? 'gold' : 'info'
                      );
                    }
                  }}
                >
                  {prizes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.display_order}. {p.name} ({formatTierLabel(p.prize_tier)} —{' '}
                      {p.remaining_quantity}/{p.quantity} left)
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <div
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    color: '#94a3b8',
                    marginBottom: '6px',
                  }}
                >
                  Draw Mode & Winner Count
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Button
                    variant={drawMode === 'single' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => onChangeDrawMode('single')}
                    data-testid="control-room-mode-single"
                  >
                    Single (1)
                  </Button>
                  <Button
                    variant={drawMode === 'multiple' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => onChangeDrawMode('multiple')}
                    data-testid="control-room-mode-multiple"
                  >
                    Multiple (Grid)
                  </Button>
                  {drawMode === 'multiple' && (
                    <Select
                      aria-label="Number of winners per draw"
                      data-testid="control-room-multi-qty"
                      value={String(multiDrawQuantity)}
                      onChange={(e) => onChangeMultiDrawQuantity(Number(e.target.value))}
                      style={{ width: '92px' }}
                    >
                      {[2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                        <option key={n} value={n}>
                          {n} Cards
                        </option>
                      ))}
                    </Select>
                  )}
                </div>
              </div>
            </div>

            {/* Selected Prize Summary Strip */}
            {selectedPrize && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '10px',
                  padding: '10px 14px',
                  borderRadius: '11px',
                  background: 'rgba(2, 8, 20, 0.58)',
                  border: '1px solid rgba(148, 163, 184, 0.16)',
                  marginBottom: '16px',
                  fontSize: '0.79rem',
                }}
              >
                <div>
                  <span style={{ color: '#94a3b8' }}>Prize Quota: </span>
                  <strong style={{ color: '#f8fafc' }}>
                    {selectedPrize.remaining_quantity} / {selectedPrize.quantity} remaining
                  </strong>
                </div>
                <div>
                  <span style={{ color: '#94a3b8' }}>Confirmed for Prize: </span>
                  <strong style={{ color: '#10b981' }} data-testid="control-room-confirmed-count">
                    {prizeAllWinnersCount}
                  </strong>
                  {prizeSkippedCount > 0 && (
                    <span style={{ color: '#fbbf24', marginLeft: '6px' }}>
                      (Lewati: {prizeSkippedCount})
                    </span>
                  )}
                </div>
                <div>
                  <span style={{ color: '#94a3b8' }}>Grid Layout: </span>
                  <strong style={{ color: '#38bdf8' }}>
                    {drawMode === 'multiple'
                      ? `${multiDrawQuantity} Winners (Max 3/Row)`
                      : '1 Centered Winner Card'}
                  </strong>
                </div>
              </div>
            )}

            {/* TWO PRIMARY PRODUCTION BUTTONS: Prepare Draw & Start Draw */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1.35fr',
                gap: '12px',
                marginBottom: '14px',
              }}
            >
              <button
                type="button"
                onClick={handlePrepareDrawClick}
                disabled={!selectedPrize}
                data-testid="control-room-prepare-draw"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '9px',
                  padding: '14px 18px',
                  borderRadius: '12px',
                  border: '1px solid rgba(56, 189, 248, 0.45)',
                  background:
                    'linear-gradient(135deg, rgba(7, 34, 68, 0.92), rgba(15, 48, 87, 0.85))',
                  color: '#e0f2fe',
                  fontSize: '0.92rem',
                  fontWeight: 800,
                  cursor: !selectedPrize ? 'not-allowed' : 'pointer',
                  opacity: !selectedPrize ? 0.5 : 1,
                }}
              >
                <Gift size={18} />
                <span>1. Prepare Draw</span>
              </button>

              <button
                type="button"
                onClick={handleStartDraw}
                disabled={
                  !selectedPrize ||
                  selectedPrize.remaining_quantity <= 0 ||
                  eligiblePoolCount <= 0 ||
                  isExecutingDraw ||
                  orchestratorSnap.isRunning
                }
                data-testid="control-room-start-draw"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '10px',
                  padding: '14px 20px',
                  borderRadius: '12px',
                  border: isGrandPrizeSelected
                    ? '1px solid rgba(251, 191, 36, 0.85)'
                    : '1px solid rgba(56, 189, 248, 0.75)',
                  background: isGrandPrizeSelected
                    ? 'linear-gradient(135deg, #f59e0b 0%, #d97706 50%, #b45309 100%)'
                    : 'linear-gradient(135deg, #005BAC 0%, #0284c7 55%, #20B8A0 100%)',
                  color: isGrandPrizeSelected ? '#0f172a' : '#ffffff',
                  fontSize: '0.98rem',
                  fontWeight: 900,
                  letterSpacing: '0.02em',
                  boxShadow: isGrandPrizeSelected
                    ? '0 10px 26px rgba(245, 158, 11, 0.35)'
                    : '0 10px 26px rgba(2, 132, 199, 0.35)',
                  cursor:
                    !selectedPrize ||
                    selectedPrize.remaining_quantity <= 0 ||
                    eligiblePoolCount <= 0 ||
                    isExecutingDraw ||
                    orchestratorSnap.isRunning
                      ? 'not-allowed'
                      : 'pointer',
                  opacity:
                    !selectedPrize ||
                    selectedPrize.remaining_quantity <= 0 ||
                    eligiblePoolCount <= 0
                      ? 0.5
                      : 1,
                }}
              >
                <Play size={18} />
                <span>2. {startDrawLabel}</span>
              </button>
            </div>

            {/* Safety & Emergency Controls Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
                paddingTop: '12px',
                borderTop: '1px solid rgba(148, 163, 184, 0.14)',
              }}
            >
              <span
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  color: '#94a3b8',
                }}
              >
                Safety Controls
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {isStagePaused ? (
                  <Button
                    variant="primary"
                    size="sm"
                    leftIcon={<Play size={14} />}
                    onClick={handleResumeAnimation}
                    data-testid="control-room-resume-animation"
                  >
                    Resume Show (Space)
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Pause size={14} />}
                    onClick={handlePauseAnimation}
                    data-testid="control-room-pause-animation"
                  >
                    Pause Show (Space)
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Monitor size={14} />}
                  onClick={() => handleRequestScreenSwitch('WELCOME', 'Standby Screen')}
                  data-testid="control-room-return-standby"
                >
                  Return to Standby
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  leftIcon={<Square size={14} />}
                  onClick={handleEmergencyStop}
                  data-testid="control-room-emergency-stop"
                >
                  Emergency Stop
                </Button>
              </div>
            </div>
          </section>

          {/* Real-Time Automated Show Progress Card */}
          <section
            data-testid="control-room-show-progress"
            style={{
              background: 'linear-gradient(165deg, rgba(4, 15, 33, 0.96), rgba(6, 20, 42, 0.96))',
              border: '1px solid rgba(56, 189, 248, 0.22)',
              borderRadius: '16px',
              padding: '16px 18px',
              boxShadow: '0 12px 28px rgba(2, 8, 23, 0.45)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
                marginBottom: '10px',
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase',
                    color: '#38bdf8',
                  }}
                >
                  Automated Show Progress
                </div>
                <div
                  style={{
                    fontSize: '0.94rem',
                    fontWeight: 800,
                    color: '#f8fafc',
                    marginTop: '2px',
                  }}
                >
                  DRAW #{String(orchestratorSnap.drawNumber).padStart(2, '0')} |{' '}
                  {selectedPrize?.name || 'No Prize Selected'}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    background: 'rgba(15, 23, 42, 0.8)',
                    border: '1px solid rgba(148, 163, 184, 0.2)',
                    fontSize: '0.76rem',
                    fontFamily: 'var(--font-mono)',
                    color: '#e2e8f0',
                  }}
                >
                  <Clock size={12} style={{ color: '#38bdf8' }} />
                  <ShowElapsedClock
                    fallbackElapsedMs={orchestratorSnap.elapsedMs}
                    isRunning={orchestratorSnap.isRunning}
                  />
                </div>
                <Badge
                  tone={
                    orchestratorSnap.state === 'COMPLETED'
                      ? 'green'
                      : orchestratorSnap.isRunning
                        ? 'blue'
                        : 'neutral'
                  }
                >
                  {orchestratorSnap.progressPercent}%
                </Badge>
              </div>
            </div>

            {/* Smooth Progress Bar */}
            <div
              style={{
                width: '100%',
                height: '6px',
                borderRadius: '999px',
                background: 'rgba(15, 23, 42, 0.85)',
                overflow: 'hidden',
                marginBottom: '12px',
              }}
            >
              <div
                style={{
                  width: `${orchestratorSnap.progressPercent}%`,
                  height: '100%',
                  background: isGrandPrizeSelected
                    ? 'linear-gradient(90deg, #f59e0b, #fbbf24)'
                    : 'linear-gradient(90deg, #005BAC, #20B8A0)',
                  transition: 'width 0.3s ease',
                }}
              />
            </div>

            {/* 7-Phase Live Checklist */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                gap: '8px',
              }}
            >
              {orchestratorSnap.checklistItems.map((item) => {
                const isDone = item.status === 'completed';
                const isActive = item.status === 'active';
                return (
                  <div
                    key={item.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      background: isActive
                        ? 'rgba(56, 189, 248, 0.14)'
                        : isDone
                          ? 'rgba(16, 185, 129, 0.08)'
                          : 'rgba(15, 23, 42, 0.45)',
                      border: isActive
                        ? '1px solid rgba(56, 189, 248, 0.45)'
                        : isDone
                          ? '1px solid rgba(16, 185, 129, 0.25)'
                          : '1px solid rgba(148, 163, 184, 0.1)',
                      fontSize: '0.76rem',
                      fontWeight: isActive ? 800 : 600,
                      color: isActive ? '#38bdf8' : isDone ? '#10b981' : '#64748b',
                    }}
                  >
                    <span>{isDone ? '✓' : isActive ? '●' : '○'}</span>
                    <span style={{ color: isActive || isDone ? '#f8fafc' : '#94a3b8' }}>
                      {item.label}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Active Drawn Winners Summary (if winners are selected/revealed) */}
            {existingCandidates.length > 0 && (
              <div
                style={{
                  marginTop: '12px',
                  paddingTop: '10px',
                  borderTop: '1px solid rgba(148, 163, 184, 0.14)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '8px',
                }}
              >
                <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#cbd5e1' }}>
                  Drawn Winner(s) ({existingCandidates.length}):
                </span>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {existingCandidates.slice(0, 6).map((w) => (
                    <Badge key={w.drawId} tone="green">
                      #{w.bibNumber} {w.participantName} ({w.category})
                    </Badge>
                  ))}
                  {existingCandidates.length > 6 && (
                    <Badge tone="neutral">+{existingCandidates.length - 6} more</Badge>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* =====================================================================
          C2. DRAW ANIMATION STYLE PRESET SELECTOR & ISOLATED PREVIEW
         ===================================================================== */}
      <DrawAnimationStyleSection
        animationSettings={animationSettings}
        selectedPrize={selectedPrize}
        sampleBibs={sampleBibs}
        isDrawRunning={false}
        onSelectPreset={handleSelectAnimationPreset}
      />

      {/* =====================================================================
          D. ORGANIZED COLLAPSIBLE SECONDARY DRAWERS
             1. Advanced / Manual Overrides & Winner Display
             2. Celebration Effects & Final Ceremony Controls
             3. Audio & Broadcast Settings
             4. Activity Log & Keyboard Shortcuts
         ===================================================================== */}
      <section
        data-testid="control-room-secondary-drawers"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        {/* Secondary Navigation Tabs */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '10px',
          }}
        >
          <button
            type="button"
            onClick={() => setOpenDrawer((prev) => (prev === 'overrides' ? null : 'overrides'))}
            data-testid="drawer-toggle-overrides"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 16px',
              borderRadius: '12px',
              background:
                openDrawer === 'overrides'
                  ? 'linear-gradient(135deg, rgba(0, 91, 172, 0.42), rgba(15, 23, 42, 0.95))'
                  : 'rgba(6, 18, 38, 0.9)',
              border:
                openDrawer === 'overrides'
                  ? '1px solid rgba(56, 189, 248, 0.55)'
                  : '1px solid rgba(148, 163, 184, 0.18)',
              color: '#f8fafc',
              fontSize: '0.82rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <Sliders size={15} style={{ color: '#38bdf8' }} />
              Advanced / Manual Overrides
            </span>
            {openDrawer === 'overrides' ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>

          <button
            type="button"
            onClick={() =>
              setOpenDrawer((prev) => (prev === 'celebration' ? null : 'celebration'))
            }
            data-testid="drawer-toggle-celebration"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 16px',
              borderRadius: '12px',
              background:
                openDrawer === 'celebration'
                  ? 'linear-gradient(135deg, rgba(245, 185, 66, 0.25), rgba(15, 23, 42, 0.95))'
                  : 'rgba(6, 18, 38, 0.9)',
              border:
                openDrawer === 'celebration'
                  ? '1px solid rgba(245, 185, 66, 0.55)'
                  : '1px solid rgba(148, 163, 184, 0.18)',
              color: '#f8fafc',
              fontSize: '0.82rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <Sparkles size={15} style={{ color: '#fbbf24' }} />
              Celebration & Final Ceremony
            </span>
            {openDrawer === 'celebration' ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>

          <button
            type="button"
            onClick={() => setOpenDrawer((prev) => (prev === 'audio' ? null : 'audio'))}
            data-testid="drawer-toggle-audio"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 16px',
              borderRadius: '12px',
              background:
                openDrawer === 'audio'
                  ? 'linear-gradient(135deg, rgba(32, 184, 160, 0.28), rgba(15, 23, 42, 0.95))'
                  : 'rgba(6, 18, 38, 0.9)',
              border:
                openDrawer === 'audio'
                  ? '1px solid rgba(32, 184, 160, 0.55)'
                  : '1px solid rgba(148, 163, 184, 0.18)',
              color: '#f8fafc',
              fontSize: '0.82rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <Volume2 size={15} style={{ color: '#20B8A0' }} />
              Audio & Broadcast Controls
            </span>
            {openDrawer === 'audio' ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>

          <button
            type="button"
            onClick={() => setOpenDrawer((prev) => (prev === 'calling' ? null : 'calling'))}
            data-testid="drawer-toggle-calling"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 16px',
              borderRadius: '12px',
              background:
                openDrawer === 'calling'
                  ? 'linear-gradient(135deg, rgba(245, 185, 66, 0.28), rgba(15, 23, 42, 0.95))'
                  : 'rgba(6, 18, 38, 0.9)',
              border:
                openDrawer === 'calling'
                  ? '1px solid rgba(245, 185, 66, 0.55)'
                  : '1px solid rgba(148, 163, 184, 0.18)',
              color: '#f8fafc',
              fontSize: '0.82rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <Megaphone size={15} style={{ color: '#fbbf24' }} />
              MC Calling Ledger ({drawHistory.filter((d) => d.draw_status !== 'invalidated').length})
            </span>
            {openDrawer === 'calling' ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>

          <button
            type="button"
            onClick={() => setOpenDrawer((prev) => (prev === 'logs' ? null : 'logs'))}
            data-testid="drawer-toggle-logs"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 16px',
              borderRadius: '12px',
              background:
                openDrawer === 'logs'
                  ? 'linear-gradient(135deg, rgba(0, 91, 172, 0.42), rgba(15, 23, 42, 0.95))'
                  : 'rgba(6, 18, 38, 0.9)',
              border:
                openDrawer === 'logs'
                  ? '1px solid rgba(56, 189, 248, 0.55)'
                  : '1px solid rgba(148, 163, 184, 0.18)',
              color: '#f8fafc',
              fontSize: '0.82rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <Keyboard size={15} style={{ color: '#38bdf8' }} />
              Activity Log & Shortcuts ({activityLogs.length})
            </span>
            {openDrawer === 'logs' ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
        </div>

        {/* DRAWER 1: Advanced / Manual Overrides */}
        {openDrawer === 'overrides' && (
          <div
            data-testid="control-room-advanced-overrides"
            style={{
              background: 'rgba(4, 15, 33, 0.96)',
              border: '1px solid rgba(56, 189, 248, 0.25)',
              borderRadius: '14px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div>
              <div
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  color: '#f8fafc',
                  marginBottom: '4px',
                }}
              >
                Manual Phase Overrides & Visual Replays (Strictly Visual — Never Re-Selects Winners)
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<FastForward size={14} />}
                  onClick={handleSkipCurrentPhase}
                  data-testid="control-room-skip-phase"
                >
                  Skip Current Phase
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Film size={14} />}
                  onClick={() =>
                    handleReplaySinglePhase('PRIZE_SHOWCASE', 'Replay Prize Showcase')
                  }
                  data-testid="control-room-replay-showcase"
                >
                  Replay Prize Showcase
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Gift size={14} />}
                  onClick={() => handleReplaySinglePhase('BOX_ENTRANCE', 'Replay Box Entrance')}
                  data-testid="control-room-replay-box-entrance"
                >
                  Replay Box Entrance
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Layers size={14} />}
                  onClick={() => handleReplaySinglePhase('BOX_OPENING', 'Replay Box Opening')}
                  data-testid="control-room-replay-box-opening"
                >
                  Replay Box Opening
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<RefreshCw size={14} />}
                  onClick={() =>
                    handleReplaySinglePhase('NUMBER_ROLLING', 'Replay Number Animation')
                  }
                  data-testid="control-room-replay-number"
                >
                  Replay Number Animation
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Trophy size={14} />}
                  onClick={() => handleReplaySinglePhase('WINNER_REVEAL', 'Replay Winner Reveal')}
                  data-testid="control-room-replay-reveal"
                >
                  Replay Winner Reveal
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Sparkles size={14} />}
                  onClick={() => handleReplaySinglePhase('CELEBRATION', 'Trigger Celebration')}
                >
                  Trigger Celebration
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<RotateCcw size={14} />}
                  onClick={handleReplayPresentation}
                  data-testid="control-room-replay-presentation"
                >
                  Restart Current Presentation (R)
                </Button>
              </div>
            </div>

            <div
              data-testid="control-room-winner-controls"
              style={{
                paddingTop: '12px',
                borderTop: '1px solid rgba(148, 163, 184, 0.14)',
              }}
            >
              <div
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  color: '#f8fafc',
                  marginBottom: '8px',
                }}
              >
                Winner Display Overrides
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Trophy size={14} />}
                  onClick={handleShowCurrentWinner}
                  disabled={existingCandidates.length === 0}
                  data-testid="control-room-show-current-winner"
                >
                  Show Current Winner
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Grid3X3 size={14} />}
                  onClick={handleShowAllMultiWinners}
                  data-testid="control-room-show-multi-winners"
                >
                  Show All Multiple Draw Winners
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  leftIcon={<Trash2 size={14} />}
                  onClick={handleClearWinnerDisplay}
                  data-testid="control-room-clear-winner-display"
                >
                  Clear Winner Display
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* DRAWER 2: Celebration Effects & Final Ceremony */}
        {openDrawer === 'celebration' && (
          <div
            style={{
              background: 'rgba(4, 15, 33, 0.96)',
              border: '1px solid rgba(245, 185, 66, 0.35)',
              borderRadius: '14px',
              padding: '16px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
              gap: '16px',
            }}
          >
            <div data-testid="control-room-celebration-controls">
              <div
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  color: '#f8fafc',
                  marginBottom: '8px',
                }}
              >
                Live Celebration & Stage Visual Effects (Overlay Only — Does Not Restart Draw)
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Sparkles size={14} />}
                  onClick={handleTriggerConfetti}
                  data-testid="control-room-trigger-confetti"
                >
                  Trigger Confetti (C)
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Flame size={14} />}
                  onClick={handleTriggerGrandCelebration}
                  data-testid="control-room-trigger-grand-celebration"
                >
                  Grand Prize Celebration
                </Button>
                <Button
                  variant="tertiary"
                  size="sm"
                  leftIcon={<RotateCcw size={14} />}
                  onClick={handleResetCelebration}
                  data-testid="control-room-reset-celebration"
                >
                  Reset Celebration Effects
                </Button>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <Button
                  variant={liveEffects.enableAmbientParticles ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() =>
                    handleToggleEffectOverride(
                      'enableAmbientParticles',
                      Boolean(liveEffects.enableAmbientParticles),
                      'Ambient Particles'
                    )
                  }
                  data-testid="control-room-toggle-particles"
                >
                  Ambient Particles: {liveEffects.enableAmbientParticles ? 'ON' : 'OFF'}
                </Button>
                <Button
                  variant={liveEffects.enableCardGlow ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() =>
                    handleToggleEffectOverride(
                      'enableCardGlow',
                      Boolean(liveEffects.enableCardGlow),
                      'Card Glow'
                    )
                  }
                  data-testid="control-room-toggle-glow"
                >
                  Card Glow: {liveEffects.enableCardGlow ? 'ON' : 'OFF'}
                </Button>
                <Button
                  variant={liveEffects.enableLightSweep ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() =>
                    handleToggleEffectOverride(
                      'enableLightSweep',
                      Boolean(liveEffects.enableLightSweep),
                      'Light Sweep'
                    )
                  }
                  data-testid="control-room-toggle-sweep"
                >
                  Light Sweep: {liveEffects.enableLightSweep ? 'ON' : 'OFF'}
                </Button>
              </div>
            </div>

            <div data-testid="control-room-final-ceremony-controls">
              <div
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  color: '#f8fafc',
                  marginBottom: '8px',
                }}
              >
                Final Ceremony Controls ({filteredCeremonyWinners.length} Winners)
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Award size={14} />}
                  onClick={handleOpenFinalCeremony}
                  data-testid="control-room-open-final-ceremony"
                >
                  Open Final Ceremony Screen
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Sparkles size={14} />}
                  onClick={handleReplayFinalCeremonyEntrance}
                  data-testid="control-room-replay-final-ceremony"
                >
                  Replay Final Ceremony Entrance
                </Button>
                <Select
                  aria-label="Filter Final Ceremony winners by prize tier"
                  data-testid="control-room-ceremony-tier-filter"
                  value={ceremonyTierFilter}
                  onChange={(e) => setCeremonyTierFilter(e.target.value)}
                  style={{ width: '175px' }}
                >
                  <option value="all">All Tiers ({confirmedWinners.length})</option>
                  {prizeTiers.map((t) => (
                    <option key={t.id} value={t.code}>
                      {t.label} Only
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </div>
        )}

        {/* DRAWER 3: Audio & Broadcast Controls */}
        {openDrawer === 'audio' && (
          <div
            data-testid="control-room-audio-controls"
            style={{
              background: 'rgba(4, 15, 33, 0.96)',
              border: '1px solid rgba(32, 184, 160, 0.35)',
              borderRadius: '14px',
              padding: '16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <Button
                variant={liveEffects.masterAudioEnabled ? 'primary' : 'secondary'}
                size="sm"
                leftIcon={
                  liveEffects.masterAudioEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />
                }
                onClick={handleToggleMasterAudio}
                data-testid="control-room-toggle-master-audio"
              >
                Master Audio: {liveEffects.masterAudioEnabled ? 'ON' : 'OFF'}
              </Button>
              <Button
                variant={liveEffects.sfxEnabled ? 'primary' : 'secondary'}
                size="sm"
                onClick={handleToggleSfx}
                data-testid="control-room-toggle-sfx"
              >
                Sound Effects: {liveEffects.sfxEnabled ? 'ON' : 'OFF'}
              </Button>
              <Button
                variant={liveEffects.grandPrizeAudioEnabled ? 'primary' : 'secondary'}
                size="sm"
                onClick={handleToggleGrandPrizeAudio}
                data-testid="control-room-toggle-gp-audio"
              >
                Grand Prize Audio: {liveEffects.grandPrizeAudioEnabled ? 'ON' : 'OFF'}
              </Button>
              <Button
                variant={liveEffects.audioMuted ? 'destructive' : 'secondary'}
                size="sm"
                leftIcon={liveEffects.audioMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                onClick={handleToggleMuteProjector}
                data-testid="control-room-mute-projector"
              >
                {liveEffects.audioMuted ? 'Unmute Projector' : 'Mute Projector'}
              </Button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '240px' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1' }}>
                Master Volume: {liveEffects.masterVolume ?? 85}%
              </span>
              <input
                type="range"
                min={0}
                max={100}
                value={liveEffects.masterVolume ?? 85}
                onChange={(e) => void handleMasterVolumeChange(Number(e.target.value))}
                data-testid="control-room-master-volume"
                style={{ flex: 1, accentColor: '#38bdf8' }}
              />
            </div>

            <div
              style={{
                width: '100%',
                borderTop: '1px solid rgba(148, 163, 184, 0.16)',
                paddingTop: '12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#94a3b8', marginRight: '4px' }}>
                  Test Stage SFX:
                </span>
                {(
                  [
                    { label: 'Countdown', run: () => soundEngine.playCountdown(3) },
                    { label: 'Box Drop', run: () => soundEngine.playBoxLanding(false) },
                    {
                      label: 'Box Charge',
                      run: () => {
                        soundEngine.startBoxExplosionTension(1.4, true);
                        window.setTimeout(() => soundEngine.stopBoxExplosionTension(), 1450);
                      },
                    },
                    { label: 'Box Pop', run: () => soundEngine.playBoxPop(false) },
                    { label: 'Card Whoosh', run: () => soundEngine.playCardOutWhoosh(true) },
                    {
                      label: 'Drum Roll',
                      run: () => {
                        soundEngine.startSpinDrumRoll(1.8);
                        window.setTimeout(() => soundEngine.stopSpinDrumRoll(true), 1850);
                      },
                    },
                    { label: 'Number Reveal', run: () => soundEngine.playRevealImpact(false) },
                    { label: 'Pemenang Fanfare', run: () => soundEngine.playCelebrationChime(true) },
                  ] as const
                ).map((cueBtn) => (
                  <Button
                    key={cueBtn.label}
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      void soundEngine.unlock().then(() => {
                        soundEngine.syncMixConfig({
                          masterEnabled: true,
                          sfxEnabled: true,
                          muted: false,
                          masterVolume: (liveEffects.masterVolume ?? 85) / 100,
                        });
                        cueBtn.run();
                      });
                    }}
                  >
                    {cueBtn.label}
                  </Button>
                ))}
              </div>

              <Button
                variant={operatorMonitorAudio ? 'primary' : 'secondary'}
                size="xs"
                onClick={() => {
                  const next = !operatorMonitorAudio;
                  if (next) void soundEngine.unlock();
                  setOperatorMonitorAudio(next);
                  showToast(
                    next
                      ? 'Operator Monitor Audio Preview ON'
                      : 'Operator Monitor Audio Preview OFF (Stage plays sound)'
                  );
                }}
                data-testid="control-room-toggle-local-preview-audio"
              >
                Monitor Preview Audio: {operatorMonitorAudio ? 'ON' : 'OFF'}
              </Button>
            </div>
          </div>
        )}

        {/* DRAWER 4: MC Calling Ledger (Merged Caller Desk in Control Room) */}
        {openDrawer === 'calling' && (
          <div
            data-testid="control-room-calling-ledger"
            style={{
              background: 'rgba(4, 15, 33, 0.96)',
              border: '1px solid rgba(245, 185, 66, 0.35)',
              borderRadius: '14px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
              }}
            >
              <div>
                <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#fde68a' }}>
                  Daftar Pemanggilan MC & Verifikasi Pemenang
                </div>
                <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                  Kelola status hadir (Pemenang) atau lewati (Tidak Hadir) untuk seluruh pemenang terundi.
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Search size={14} style={{ color: '#94a3b8' }} />
                <input
                  type="text"
                  value={mcLedgerSearch}
                  onChange={(e) => setMcLedgerSearch(e.target.value)}
                  placeholder="Cari BIB / Nama / Hadiah..."
                  data-testid="control-room-calling-search"
                  style={{
                    background: 'rgba(15, 23, 42, 0.85)',
                    border: '1px solid rgba(148, 163, 184, 0.25)',
                    borderRadius: '8px',
                    padding: '6px 10px',
                    color: '#f8fafc',
                    fontSize: '0.76rem',
                    width: '220px',
                  }}
                />
              </div>
            </div>

            {filteredMcLedgerDraws.length === 0 ? (
              <div style={{ fontSize: '0.78rem', color: '#94a3b8', padding: '10px 0' }}>
                Belum ada pemenang terundi.
              </div>
            ) : (
              <div
                style={{
                  maxHeight: '280px',
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                {filteredMcLedgerDraws.map((d) => {
                  const isSkipped = d.call_status === 'skipped';
                  const isPresent = d.draw_status === 'confirmed' && d.call_status === 'confirmed';
                  return (
                    <div
                      key={d.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '8px',
                        padding: '8px 12px',
                        borderRadius: '10px',
                        background: 'rgba(15, 23, 42, 0.7)',
                        border: '1px solid rgba(148, 163, 184, 0.16)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span
                          style={{
                            fontFamily: 'var(--font-mono)',
                            fontWeight: 800,
                            color: isSkipped ? '#fca5a5' : '#fbbf24',
                          }}
                        >
                          #{d.bib_number_snapshot}
                        </span>
                        <div style={{ fontSize: '0.78rem' }}>
                          <strong style={{ color: '#f8fafc' }}>
                            {d.participant_name_snapshot}
                          </strong>
                          <span style={{ color: '#94a3b8', marginLeft: '8px' }}>
                            {d.prize_name}
                          </span>
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Badge tone={isSkipped ? 'danger' : isPresent ? 'green' : 'gold'}>
                          {isSkipped ? 'Dilewati' : isPresent ? 'Pemenang' : 'Menunggu MC'}
                        </Badge>
                        {!isPresent && (
                          <Button
                            variant="success"
                            size="xs"
                            leftIcon={<CheckCircle2 size={12} />}
                            disabled={isMcVerifying}
                            onClick={() => void handleMcMarkWinner(d)}
                          >
                            Pemenang
                          </Button>
                        )}
                        {!isSkipped && (
                          <Button
                            variant="destructive"
                            size="xs"
                            leftIcon={<SkipForward size={12} />}
                            disabled={isMcVerifying}
                            onClick={() => void handleMcSkipWinner(d)}
                          >
                            Lewati
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* DRAWER 5: Activity Log & Keyboard Shortcuts */}
        {openDrawer === 'logs' && (
          <div
            data-testid="control-room-activity-log"
            style={{
              background: 'rgba(4, 15, 33, 0.96)',
              border: '1px solid rgba(56, 189, 248, 0.25)',
              borderRadius: '14px',
              padding: '16px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
              gap: '16px',
            }}
          >
            <div>
              <div
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  color: '#f8fafc',
                  marginBottom: '8px',
                }}
              >
                Operator Production Shortcuts
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '0.75rem' }}>
                <Badge tone="neutral">[Space] Pause / Resume</Badge>
                <Badge tone="neutral">[S] Start Automated Draw</Badge>
                <Badge tone="neutral">[R] Replay Presentation</Badge>
                <Badge tone="neutral">[C] Trigger Confetti</Badge>
                <Badge tone="neutral">[F] Fullscreen Monitor</Badge>
                <Badge tone="neutral">[Esc] Standby Screen</Badge>
              </div>
            </div>

            <div style={{ maxHeight: '210px', overflowY: 'auto' }}>
              <div
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  color: '#f8fafc',
                  marginBottom: '8px',
                }}
              >
                Recent Production Events
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {activityLogs.slice(0, 12).map((entry) => (
                  <div
                    key={entry.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      background: 'rgba(15, 23, 42, 0.65)',
                      fontSize: '0.74rem',
                    }}
                  >
                    <div>
                      <strong style={{ color: '#e2e8f0' }}>{entry.action}</strong>
                      <span style={{ color: '#94a3b8', marginLeft: '8px' }}>{entry.detail}</span>
                    </div>
                    <span style={{ fontFamily: 'var(--font-mono)', color: '#64748b' }}>
                      {entry.time}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Safety Confirmation Modal */}
      <ConfirmModal
        open={Boolean(confirmState)}
        title={confirmState?.title || 'Confirm Action'}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        variant={confirmState?.variant || 'warning'}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
};
