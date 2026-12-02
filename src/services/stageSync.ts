/**
 * BCA × CitraLand Marathon — Authoritative Stage State Machine & Multi-Window Sync Bus
 *
 * Guarantees:
 * 1. Fresh application launch ALWAYS initializes in 'WELCOME' — never jumps into rolling due to stale storage.
 * 2. Selecting a prize does NOT start a draw; clicking PREPARE DRAW transitions to 'DRAW_PREPARATION' / 'READY'
 *    where the central 3D gift box is visible and CLOSED.
 * 3. Only explicit START DRAW transitions through:
 *    READY -> COUNTDOWN -> BOX_ANIMATION -> NUMBER_SELECTION -> BOX_REVEAL -> WINNER_REVEAL -> WINNER_CONFIRMED -> NEXT_DRAW.
 * 4. Synchronizes instantaneously across Tauri multi-windows (via Tauri events + BroadcastChannel + storage events)
 *    and tracks live projector connection heartbeat.
 */

import { isTauriEnvironment } from './tauri';
import { realtimeClient } from './realtimeClient';
import type {
  CanonicalStageScene,
  DrawAnimationSettings,
  GrandPrizeExperienceSettings,
  Prize,
  PrizeProjectorSyncStatus,
  PrizeSyncState,
  StageBrandingSettings,
  StageCelebrationAction,
  StageLiveEffectOverrides,
  StageScene,
  StageSyncPayload,
  WelcomeSlideId,
} from '@/types';
import {
  PAGE_1_MARATHON_BRAND_WELCOME,
  PAGE_2_ORBITAL_PRIZE_SHOWCASE,
  PAGE_3_PRIZE_WINNER_OVERVIEW,
} from '@/types';
import {
  DEFAULT_ANIMATION_SETTINGS,
  DEFAULT_GRAND_PRIZE_EXPERIENCE_SETTINGS,
  parseAnimationSettingsJson,
  sanitizeAnimationSettings,
  sanitizeGrandPrizeExperienceSettings,
  sanitizeStageBranding,
} from '@/constants/animationSettings';

const STORAGE_KEY = 'gbd_stage_sync_v2';
const ANIM_SETTINGS_KEY = 'gbd_animation_settings_v1';
const GRAND_PRIZE_EXPERIENCE_KEY = 'gbd_grand_prize_experience_v1';
const PRIZES_SYNC_KEY = 'gbd_prizes_sync_v1';
const PRIZES_ACK_KEY = 'gbd_prizes_ack_v1';
const SESSION_KEY = 'gbd_operator_session_id';
const CHANNEL_NAME = 'gbd_stage_sync_channel';
const TAURI_SYNC_EVENT = 'gbd-stage-sync';
const TAURI_ANIM_EVENT = 'gbd-animation-settings';
const TAURI_PRIZES_UPDATED_EVENT = 'prizes:updated';
const TAURI_PRIZES_ACK_EVENT = 'prizes:ack';
const TAURI_PING_EVENT = 'gbd-stage-ping';
const TAURI_PONG_EVENT = 'gbd-stage-pong';
const TAURI_CLOSE_EVENT = 'gbd-stage-close';

export interface PrizesUpdatedEvent {
  revision: number;
  prizes: Prize[];
  action: string;
  timestamp: number;
}

export interface PrizesAckEvent {
  revision: number;
  activeCount: number;
  stageWindowId: string;
  timestamp: number;
}

// Transient animation scenes that must NEVER be restored cold from stale storage on a fresh launch
const TRANSIENT_DRAW_SCENES = new Set<CanonicalStageScene>([
  'COUNTDOWN',
  'BOX_ANIMATION',
  'NUMBER_SELECTION',
  'BOX_REVEAL',
]);

export function normalizeStageScene(scene?: StageScene | string | null): CanonicalStageScene {
  switch (scene) {
    case 'WELCOME':
    case 'STANDBY':
    case 'OPENING':
      return 'WELCOME';
    case 'DRAW_PREPARATION':
    case 'PRIZE_REVEAL':
      return 'DRAW_PREPARATION';
    case 'READY':
      return 'READY';
    case 'COUNTDOWN':
      return 'COUNTDOWN';
    case 'BOX_ANIMATION':
    case 'SHUFFLE':
      return 'BOX_ANIMATION';
    case 'NUMBER_SELECTION':
    case 'DRAWING':
      return 'NUMBER_SELECTION';
    case 'BOX_REVEAL':
      return 'BOX_REVEAL';
    case 'WINNER_REVEAL':
    case 'REVEAL':
      return 'WINNER_REVEAL';
    case 'WINNER_CONFIRMED':
    case 'WINNER_CONFIRMATION':
      return 'WINNER_CONFIRMED';
    case 'NEXT_DRAW':
    case 'NEXT':
      return 'NEXT_DRAW';
    case 'FINAL_CELEBRATION':
      return 'FINAL_CELEBRATION';
    default:
      return 'WELCOME';
  }
}

type SyncMessage =
  | { type: 'STATE_UPDATE'; payload: StageSyncPayload }
  | { type: 'ANIMATION_SETTINGS_UPDATE'; settings: DrawAnimationSettings; timestamp: number }
  | { type: 'PRIZES_UPDATED'; event: PrizesUpdatedEvent }
  | { type: 'PRIZES_ACK'; ack: PrizesAckEvent }
  | { type: 'STAGE_PING'; stageWindowId: string; timestamp: number }
  | {
      type: 'STAGE_PONG';
      stageWindowId: string;
      ackedPrizesRevision?: number;
      activeCount?: number;
      timestamp: number;
    }
  | { type: 'REQUEST_CURRENT_STATE'; stageWindowId: string }
  | { type: 'CLOSE_STAGE_WINDOW'; timestamp: number };

class StageSyncBus {
  private sessionId: string;
  private sequenceId: number = 0;
  private channel: BroadcastChannel | null = null;
  private listeners = new Set<(payload: StageSyncPayload) => void>();
  private animationSettingsListeners = new Set<(settings: DrawAnimationSettings) => void>();
  private prizesListeners = new Set<(event: PrizesUpdatedEvent) => void>();
  private prizeSyncStatusListeners = new Set<(status: PrizeProjectorSyncStatus) => void>();
  private connectionListeners = new Set<(connected: boolean) => void>();
  private lastProjectorPongAt: number = 0;
  private heartbeatExpiryTimer: ReturnType<typeof setTimeout> | null = null;
  private currentPayload: StageSyncPayload;
  private currentAnimationSettings: DrawAnimationSettings = { ...DEFAULT_ANIMATION_SETTINGS };
  private latestPrizesEvent: PrizesUpdatedEvent | null = null;
  private prizesRevision: number = 1;
  private ackedPrizesRevision: number = 0;
  private ackedActiveCount: number | null = null;
  private lastPrizesAckAt: number | null = null;
  private syncFailed: boolean = false;
  private isInitializedAsOperator: boolean = false;
  private lastPingSentAt: number = 0;

  constructor() {
    this.sessionId = this.resolveOrCreateSessionId();
    this.currentAnimationSettings = this.readPersistedAnimationSettings();
    this.latestPrizesEvent = this.readPersistedPrizesEvent();
    if (this.latestPrizesEvent) {
      this.prizesRevision = Math.max(1, this.latestPrizesEvent.revision);
    }
    this.currentPayload = this.createInitialWelcomePayload();

    if (typeof window !== 'undefined') {
      if ('BroadcastChannel' in window) {
        try {
          this.channel = new BroadcastChannel(CHANNEL_NAME);
          this.channel.onmessage = (ev: MessageEvent<SyncMessage>) => {
            this.handleIncomingMessage(ev.data);
          };
        } catch {
          this.channel = null;
        }
      }

      window.addEventListener('storage', (e: StorageEvent) => {
        if (e.key === STORAGE_KEY && e.newValue) {
          try {
            const parsed = JSON.parse(e.newValue) as StageSyncPayload;
            this.acceptRemotePayload(parsed);
          } catch {
            // Ignore malformed JSON
          }
        } else if (e.key === ANIM_SETTINGS_KEY && e.newValue) {
          this.acceptRemoteAnimationSettings(parseAnimationSettingsJson(e.newValue));
        } else if (e.key === PRIZES_SYNC_KEY && e.newValue) {
          try {
            const parsed = JSON.parse(e.newValue) as PrizesUpdatedEvent;
            this.acceptRemotePrizesUpdated(parsed);
          } catch {
            // Ignore malformed JSON
          }
        } else if (e.key === PRIZES_ACK_KEY && e.newValue) {
          try {
            const parsed = JSON.parse(e.newValue) as PrizesAckEvent;
            this.acceptRemotePrizesAck(parsed);
          } catch {
            // Ignore malformed JSON
          }
        }
      });

      this.setupTauriListeners();
    }
  }

  private readPersistedPrizesEvent(): PrizesUpdatedEvent | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem(PRIZES_SYNC_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PrizesUpdatedEvent;
        if (parsed && typeof parsed.revision === 'number' && Array.isArray(parsed.prizes)) {
          return parsed;
        }
      }
    } catch {
      // Ignore
    }
    return null;
  }

  private readPersistedAnimationSettings(): DrawAnimationSettings {
    if (typeof window === 'undefined') {
      return { ...DEFAULT_ANIMATION_SETTINGS };
    }
    let base: DrawAnimationSettings = { ...DEFAULT_ANIMATION_SETTINGS };
    try {
      const raw = localStorage.getItem(ANIM_SETTINGS_KEY);
      if (raw) {
        base = parseAnimationSettingsJson(raw);
      }
    } catch {
      // Fallback to defaults
    }
    try {
      const rawGrand = localStorage.getItem(GRAND_PRIZE_EXPERIENCE_KEY);
      if (rawGrand) {
        const parsedGrand = JSON.parse(rawGrand) as Partial<GrandPrizeExperienceSettings>;
        base = {
          ...base,
          grandPrizeExperience: sanitizeGrandPrizeExperienceSettings(parsedGrand),
        };
      }
    } catch {
      // Ignore malformed grand prize config
    }
    return base;
  }

  private resolveOrCreateSessionId(): string {
    if (typeof window === 'undefined') return 'server';
    try {
      const existing = window.sessionStorage.getItem(SESSION_KEY);
      if (existing) return existing;
      const fresh = 'sess_' + Math.random().toString(36).substring(2, 10) + '_' + Date.now();
      window.sessionStorage.setItem(SESSION_KEY, fresh);
      return fresh;
    } catch {
      return 'sess_' + Date.now();
    }
  }

  private createInitialWelcomePayload(): StageSyncPayload {
    return {
      scene: 'WELCOME',
      sessionId: this.sessionId,
      sequenceId: 0,
      prize: null,
      upcomingPrize: null,
      poolSize: 0,
      countdown: 3,
      drawNumber: 1,
      totalDrawsForPrize: 1,
      completedDrawsForPrize: 0,
      winner: null,
      winners: [],
      sampleBibs: [],
      isPaused: false,
      celebrationAction: null,
      celebrationNonce: 0,
      orbitalShowcaseTierFilter: null,
      liveEffectOverrides: undefined,
      timestamp: Date.now(),
    };
  }

  private async setupTauriListeners() {
    if (!isTauriEnvironment()) return;
    try {
      const { listen } = await import('@tauri-apps/api/event');
      await listen<StageSyncPayload>(TAURI_SYNC_EVENT, (event) => {
        this.acceptRemotePayload(event.payload);
      });
      await listen<DrawAnimationSettings>(TAURI_ANIM_EVENT, (event) => {
        this.acceptRemoteAnimationSettings(sanitizeAnimationSettings(event.payload));
      });
      await listen<PrizesUpdatedEvent>(TAURI_PRIZES_UPDATED_EVENT, (event) => {
        this.acceptRemotePrizesUpdated(event.payload);
      });
      await listen<PrizesAckEvent>(TAURI_PRIZES_ACK_EVENT, (event) => {
        this.acceptRemotePrizesAck(event.payload);
      });
      await listen<{ stageWindowId: string }>(TAURI_PING_EVENT, () => {
        this.recordProjectorHeartbeat();
        if (this.isInitializedAsOperator) {
          this.broadcastPayload(this.currentPayload, false);
          this.broadcastAnimationSettings(this.currentAnimationSettings, false);
          if (this.latestPrizesEvent) {
            this.broadcastPrizesUpdated(this.latestPrizesEvent, false);
          }
        }
      });
      await listen<{ stageWindowId: string; ackedPrizesRevision?: number; activeCount?: number }>(
        TAURI_PONG_EVENT,
        (event) => {
          this.recordProjectorHeartbeat();
          if (
            event.payload &&
            typeof event.payload.ackedPrizesRevision === 'number' &&
            event.payload.ackedPrizesRevision > 0
          ) {
            this.acceptRemotePrizesAck({
              revision: event.payload.ackedPrizesRevision,
              activeCount: event.payload.activeCount ?? 0,
              stageWindowId: event.payload.stageWindowId || 'stage',
              timestamp: Date.now(),
            });
          }
        }
      );
      await listen(TAURI_CLOSE_EVENT, () => {
        if (!this.isInitializedAsOperator) {
          this.closeSelfIfStageWindow();
        }
      });
    } catch {
      // Ignore if Tauri event plugin unavailable
    }
  }

  private closeSelfIfStageWindow() {
    if (typeof window === 'undefined') return;
    if (isTauriEnvironment()) {
      import('@tauri-apps/api/webviewWindow')
        .then(async ({ getCurrentWebviewWindow }) => {
          const currentWin = getCurrentWebviewWindow();
          if (currentWin && currentWin.label === 'stage') {
            await currentWin.setFullscreen(false).catch(() => {});
            await currentWin.close().catch(() => currentWin.destroy());
          }
        })
        .catch(() => {});
    }
    try {
      window.close();
    } catch {
      // Ignore
    }
  }

  private handleIncomingMessage(msg: SyncMessage) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'STATE_UPDATE':
        this.acceptRemotePayload(msg.payload);
        break;
      case 'ANIMATION_SETTINGS_UPDATE':
        this.acceptRemoteAnimationSettings(sanitizeAnimationSettings(msg.settings));
        break;
      case 'PRIZES_UPDATED':
        this.acceptRemotePrizesUpdated(msg.event);
        break;
      case 'PRIZES_ACK':
        this.acceptRemotePrizesAck(msg.ack);
        break;
      case 'REQUEST_CURRENT_STATE':
        this.recordProjectorHeartbeat();
        if (this.isInitializedAsOperator) {
          this.postChannel({ type: 'STATE_UPDATE', payload: this.currentPayload });
          this.postChannel({
            type: 'ANIMATION_SETTINGS_UPDATE',
            settings: this.currentAnimationSettings,
            timestamp: Date.now(),
          });
          if (this.latestPrizesEvent) {
            this.postChannel({
              type: 'PRIZES_UPDATED',
              event: this.latestPrizesEvent,
            });
          }
        }
        break;
      case 'STAGE_PING':
        if (!this.isInitializedAsOperator) {
          this.postChannel({
            type: 'STAGE_PONG',
            stageWindowId: msg.stageWindowId,
            ackedPrizesRevision: this.ackedPrizesRevision || this.prizesRevision,
            activeCount: this.ackedActiveCount ?? undefined,
            timestamp: Date.now(),
          });
        }
        break;
      case 'STAGE_PONG':
        this.recordProjectorHeartbeat();
        if (typeof msg.ackedPrizesRevision === 'number' && msg.ackedPrizesRevision > 0) {
          this.acceptRemotePrizesAck({
            revision: msg.ackedPrizesRevision,
            activeCount: msg.activeCount ?? this.ackedActiveCount ?? 0,
            stageWindowId: msg.stageWindowId,
            timestamp: msg.timestamp,
          });
        }
        break;
      case 'CLOSE_STAGE_WINDOW':
        if (!this.isInitializedAsOperator) {
          this.closeSelfIfStageWindow();
        }
        break;
    }
  }

  private acceptRemoteAnimationSettings(settings: DrawAnimationSettings) {
    const clean = sanitizeAnimationSettings(settings);
    this.currentAnimationSettings = clean;
    this.animationSettingsListeners.forEach((cb) => cb(clean));
  }

  private acceptRemotePrizesUpdated(event: PrizesUpdatedEvent) {
    if (!event || !Array.isArray(event.prizes)) return;
    if (this.latestPrizesEvent && event.revision < this.latestPrizesEvent.revision) {
      return;
    }
    this.latestPrizesEvent = event;
    this.prizesRevision = Math.max(this.prizesRevision, event.revision);
    this.prizesListeners.forEach((cb) => cb(event));
    this.notifyPrizeSyncStatusListeners();
  }

  private acceptRemotePrizesAck(ack: PrizesAckEvent) {
    if (!ack || typeof ack.revision !== 'number') return;
    this.recordProjectorHeartbeat();
    if (ack.revision >= this.ackedPrizesRevision) {
      this.ackedPrizesRevision = ack.revision;
      this.ackedActiveCount = ack.activeCount;
      this.lastPrizesAckAt = ack.timestamp || Date.now();
      this.syncFailed = false;
      this.notifyPrizeSyncStatusListeners();
    }
  }

  private notifyPrizeSyncStatusListeners() {
    const status = this.getPrizeSyncStatus();
    this.prizeSyncStatusListeners.forEach((cb) => cb(status));
  }

  private scheduleHeartbeatExpiry() {
    if (this.heartbeatExpiryTimer !== null) {
      clearTimeout(this.heartbeatExpiryTimer);
      this.heartbeatExpiryTimer = null;
    }
    this.heartbeatExpiryTimer = setTimeout(() => {
      this.heartbeatExpiryTimer = null;
      if (!this.isProjectorConnected()) {
        this.notifyConnectionListeners(false);
        this.notifyPrizeSyncStatusListeners();
      }
    }, 6600);
  }

  private recordProjectorHeartbeat() {
    const wasConnected = this.isProjectorConnected();
    this.lastProjectorPongAt = Date.now();
    this.scheduleHeartbeatExpiry();
    if (!wasConnected) {
      this.notifyConnectionListeners(true);
      this.notifyPrizeSyncStatusListeners();
    }
  }

  public getSessionId(): string {
    return this.sessionId;
  }

  private isDuplicateOrStalePayload(payload: StageSyncPayload): boolean {
    if (!payload || !payload.scene) return true;
    const normalized = normalizeStageScene(payload.scene);
    const cur = this.currentPayload;

    // 1. Exact duplicate across multiple transports (BroadcastChannel + localStorage + Tauri IPC + WS)
    if (
      cur.sessionId === payload.sessionId &&
      cur.sequenceId === payload.sequenceId &&
      cur.scene === normalized &&
      cur.timestamp === payload.timestamp &&
      cur.countdown === payload.countdown &&
      (cur.winner?.drawId ?? null) === (payload.winner?.drawId ?? null) &&
      (cur.winners?.length ?? 0) === (payload.winners?.length ?? 0) &&
      (cur.prize?.id ?? null) === (payload.prize?.id ?? null) &&
      (cur.activeWelcomeSlide ?? null) === (payload.activeWelcomeSlide ?? null) &&
      (cur.slideshowManualNonce ?? null) === (payload.slideshowManualNonce ?? null) &&
      Boolean(cur.isPaused) === Boolean(payload.isPaused) &&
      (cur.celebrationAction ?? null) === (payload.celebrationAction ?? null) &&
      (cur.celebrationNonce ?? 0) === (payload.celebrationNonce ?? 0) &&
      (cur.celebrationOrigin?.x ?? null) === (payload.celebrationOrigin?.x ?? null) &&
      (cur.celebrationOrigin?.y ?? null) === (payload.celebrationOrigin?.y ?? null) &&
      Boolean(cur.celebrationIsGrand) === Boolean(payload.celebrationIsGrand) &&
      (cur.replayNonce ?? 0) === (payload.replayNonce ?? 0) &&
      (cur.orchestratorState ?? null) === (payload.orchestratorState ?? null) &&
      (cur.boxPresentationNonce ?? 0) === (payload.boxPresentationNonce ?? 0) &&
      JSON.stringify(cur.liveEffectOverrides ?? null) ===
        JSON.stringify(payload.liveEffectOverrides ?? null)
    ) {
      return true;
    }

    // 2. Monotonic sequence check within same session
    if (payload.sessionId && payload.sessionId === cur.sessionId) {
      if (typeof payload.sequenceId === 'number' && payload.sequenceId <= cur.sequenceId) {
        return true;
      }
    }

    // 3. Reject stale snapshots from the SAME sender session (or older un-sessioned timestamp from same source)
    if (
      payload.sessionId &&
      payload.sessionId === cur.sessionId &&
      typeof payload.timestamp === 'number' &&
      typeof cur.timestamp === 'number' &&
      payload.timestamp < cur.timestamp
    ) {
      return true;
    }

    return false;
  }

  /**
   * Applies an authoritative remote stage snapshot (e.g. from Central Server WS) locally on this window
   * WITHOUT re-broadcasting back over BroadcastChannel, localStorage, or Tauri IPC (prevents ping-pong loops).
   */
  public applyRemoteStageState(payload: StageSyncPayload): boolean {
    if (this.isDuplicateOrStalePayload(payload)) {
      return false;
    }
    const next: StageSyncPayload = {
      ...payload,
      scene: normalizeStageScene(payload.scene),
    };
    this.currentPayload = next;
    if (typeof payload.sequenceId === 'number' && payload.sequenceId > this.sequenceId) {
      this.sequenceId = payload.sequenceId;
    }
    this.listeners.forEach((cb) => cb(this.currentPayload));
    return true;
  }

  private acceptRemotePayload(payload: StageSyncPayload) {
    if (this.isDuplicateOrStalePayload(payload)) {
      return;
    }
    this.currentPayload = {
      ...payload,
      scene: normalizeStageScene(payload.scene),
    };
    this.listeners.forEach((cb) => cb(this.currentPayload));
  }

  private postChannel(msg: SyncMessage) {
    try {
      this.channel?.postMessage(msg);
    } catch {
      // Ignore closed channel
    }
  }

  private notifyConnectionListeners(connected: boolean) {
    this.connectionListeners.forEach((cb) => cb(connected));
  }

  /**
   * Called once by the Operator App root on mount.
   * Ensures a fresh application launch resets stale storage to WELCOME instead of jumping into rolling!
   * If operator navigates between internal routes within the SAME session, preserves currentPayload.
   */
  public initOperatorSession(): StageSyncPayload {
    if (!this.isInitializedAsOperator) {
      this.isInitializedAsOperator = true;
      let restoredInSameSession: StageSyncPayload | null = null;
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as StageSyncPayload;
          // ONLY restore if it belongs to the exact same live browser/webview session
          // AND is NOT a mid-flight rolling animation!
          if (
            parsed.sessionId === this.sessionId &&
            !TRANSIENT_DRAW_SCENES.has(normalizeStageScene(parsed.scene))
          ) {
            restoredInSameSession = {
              ...parsed,
              scene: normalizeStageScene(parsed.scene),
            };
          }
        }
      } catch {
        restoredInSameSession = null;
      }

      if (restoredInSameSession) {
        this.currentPayload = restoredInSameSession;
        this.sequenceId = restoredInSameSession.sequenceId;
      } else {
        // Fresh launch: guarantee clean WELCOME state!
        this.sequenceId = 1;
        this.currentPayload = {
          ...this.createInitialWelcomePayload(),
          sequenceId: this.sequenceId,
        };
        this.persistAndEmit(this.currentPayload);
      }
    }
    return this.currentPayload;
  }

  /**
   * Called by the Stage Display (/stage) on mount to safely get initial state
   * and request authoritative sync from any active Operator window.
   */
  public initStageDisplay(): StageSyncPayload {
    const stageWindowId = 'stage_' + Math.random().toString(36).substring(2, 8);
    let safeInitial = this.createInitialWelcomePayload();

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as StageSyncPayload;
        const normalized = normalizeStageScene(parsed.scene);
        const ageMs = Date.now() - (parsed.timestamp || 0);

        // Safety Guard: Never boot cold into a transient rolling/countdown scene if payload is stale (> 12s)
        // Only allow recent live states or stable resting states from recent operator activity (< 4 hours)
        if (ageMs < 4 * 60 * 60 * 1000) {
          if (TRANSIENT_DRAW_SCENES.has(normalized) && ageMs > 12_000) {
            safeInitial = {
              ...parsed,
              scene: parsed.prize ? 'DRAW_PREPARATION' : 'WELCOME',
              timestamp: Date.now(),
            };
          } else {
            safeInitial = {
              ...parsed,
              scene: normalized,
            };
          }
        }
      }
    } catch {
      // Fallback to WELCOME
    }

    this.currentPayload = safeInitial;

    // Request live state from operator window immediately
    this.postChannel({ type: 'REQUEST_CURRENT_STATE', stageWindowId });
    this.postChannel({ type: 'STAGE_PONG', stageWindowId, timestamp: Date.now() });

    if (isTauriEnvironment()) {
      import('@tauri-apps/api/event')
        .then(({ emit }) => {
          emit(TAURI_PING_EVENT, { stageWindowId });
        })
        .catch(() => {});
    }

    return this.currentPayload;
  }

  /**
   * Authoritative state update from Operator controls
   */
  public publish(
    scene: StageScene,
    updates?: Partial<
      Omit<StageSyncPayload, 'scene' | 'sessionId' | 'sequenceId' | 'timestamp'>
    >
  ): StageSyncPayload {
    this.sequenceId += 1;
    const canonical = normalizeStageScene(scene);
    const next: StageSyncPayload = {
      ...this.currentPayload,
      ...updates,
      scene: canonical,
      sessionId: this.sessionId,
      sequenceId: this.sequenceId,
      timestamp: Date.now(),
    };
    this.currentPayload = next;
    this.persistAndEmit(next);
    return next;
  }

  private persistAndEmit(payload: StageSyncPayload) {
    this.broadcastPayload(payload, true);
    this.listeners.forEach((cb) => cb(payload));
  }

  private broadcastPayload(payload: StageSyncPayload, writeStorage: boolean) {
    if (writeStorage && typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        // Maintain legacy key for any external listeners without stale boot side effects
        localStorage.setItem('gbd_stage_sync_payload', JSON.stringify(payload));
      } catch {
        // Ignore storage quota
      }
    }

    this.postChannel({ type: 'STATE_UPDATE', payload });

    if (isTauriEnvironment()) {
      import('@tauri-apps/api/event')
        .then(({ emit }) => {
          emit(TAURI_SYNC_EVENT, payload);
        })
        .catch(() => {});
    }
  }

  public getAnimationSettings(): DrawAnimationSettings {
    return { ...this.currentAnimationSettings };
  }

  public getBrandingSettings(): StageBrandingSettings {
    return sanitizeStageBranding({
      tagline: this.currentAnimationSettings.tagline,
      showTagline: this.currentAnimationSettings.showTagline,
    });
  }

  /**
   * Presentation Gift Box Actions (Presentation mode only — strictly visual, never triggers a draw)
   */
  public triggerBoxOpening(): StageSyncPayload {
    return this.publish(this.currentPayload.scene, {
      boxPresentationAction: 'open',
      boxPresentationNonce: Date.now(),
    });
  }

  public resetGiftBox(): StageSyncPayload {
    return this.publish(this.currentPayload.scene, {
      boxPresentationAction: 'reset',
      boxPresentationNonce: Date.now(),
    });
  }

  public previewBoxOpening(): StageSyncPayload {
    return this.publish(this.currentPayload.scene, {
      boxPresentationAction: 'preview',
      boxPresentationNonce: Date.now(),
    });
  }

  public setAnimationPaused(isPaused: boolean): StageSyncPayload {
    return this.publish(this.currentPayload.scene, {
      isPaused,
    });
  }

  public triggerCelebrationAction(
    action: StageCelebrationAction,
    extra: Partial<StageSyncPayload> = {}
  ): StageSyncPayload {
    const nextScene = extra.scene ? normalizeStageScene(extra.scene) : this.currentPayload.scene;
    const isReplayAction =
      action === 'replay-reveal' ||
      action === 'replay-number' ||
      action === 'replay-prize-showcase' ||
      action === 'replay-box-entrance' ||
      action === 'replay-box-opening';
    const prevNonce = this.currentPayload.celebrationNonce ?? 0;
    const now = Math.max(Date.now(), prevNonce + 1);
    return this.publish(nextScene, {
      ...extra,
      celebrationAction: action,
      celebrationNonce: now,
      celebrationOrigin:
        extra.celebrationOrigin !== undefined ? extra.celebrationOrigin : null,
      celebrationIsGrand:
        extra.celebrationIsGrand !== undefined ? extra.celebrationIsGrand : undefined,
      ...(isReplayAction ? { replayNonce: now } : {}),
    });
  }

  public publishLiveEffectOverrides(
    overrides: Partial<StageLiveEffectOverrides>
  ): StageSyncPayload {
    return this.publish(this.currentPayload.scene, {
      liveEffectOverrides: {
        ...(this.currentPayload.liveEffectOverrides || {}),
        ...overrides,
      },
    });
  }

  /**
   * Sets or previews the active Welcome Slideshow slide
   * ('brand-welcome' | 'orbital-prize-showcase' | 'prize-winner-overview' | 'prizes' | PAGE_* constants)
   */
  public setSlideshowActiveSlide(
    slide:
      | WelcomeSlideId
      | typeof PAGE_1_MARATHON_BRAND_WELCOME
      | typeof PAGE_2_ORBITAL_PRIZE_SHOWCASE
      | typeof PAGE_3_PRIZE_WINNER_OVERVIEW
  ): StageSyncPayload {
    const resolvedSlide: WelcomeSlideId =
      slide === PAGE_1_MARATHON_BRAND_WELCOME
        ? 'brand-welcome'
        : slide === PAGE_2_ORBITAL_PRIZE_SHOWCASE
          ? 'orbital-prize-showcase'
          : slide === PAGE_3_PRIZE_WINNER_OVERVIEW
            ? 'prize-winner-overview'
            : slide;
    return this.publish('WELCOME', {
      activeWelcomeSlide: resolvedSlide,
      slideshowManualNonce: Date.now(),
    });
  }

  /**
   * Sets the active prize grouping/tier filter for the 3D Orbital Prize Showcase.
   * Passing null, '', or 'all' displays all active prizes.
   * When `options.showOrbitalSlide` is true, also switches the stage immediately to the 3D Orbital Showcase slide.
   */
  public setOrbitalShowcaseTierFilter(
    tierFilter: string | null | undefined,
    options?: { showOrbitalSlide?: boolean }
  ): StageSyncPayload {
    const raw = typeof tierFilter === 'string' ? tierFilter.trim() : '';
    const normalized = raw && raw.toLowerCase() !== 'all' ? raw : null;
    if (options?.showOrbitalSlide) {
      return this.publish('WELCOME', {
        orbitalShowcaseTierFilter: normalized,
        activeWelcomeSlide: 'orbital-prize-showcase',
        slideshowManualNonce: Date.now(),
      });
    }
    return this.publish(this.currentPayload.scene, {
      orbitalShowcaseTierFilter: normalized,
    });
  }

  public publishBrandingSettings(
    raw: Partial<StageBrandingSettings>
  ): StageBrandingSettings {
    const cleanBranding = sanitizeStageBranding({
      ...this.getBrandingSettings(),
      ...raw,
    });
    this.publishAnimationSettings(cleanBranding);
    return cleanBranding;
  }

  public getGrandPrizeExperienceSettings(): GrandPrizeExperienceSettings {
    return sanitizeGrandPrizeExperienceSettings(
      this.currentAnimationSettings.grandPrizeExperience ??
        DEFAULT_GRAND_PRIZE_EXPERIENCE_SETTINGS
    );
  }

  public publishGrandPrizeExperienceSettings(
    raw: Partial<GrandPrizeExperienceSettings> | GrandPrizeExperienceSettings
  ): GrandPrizeExperienceSettings {
    const cleanGrand = sanitizeGrandPrizeExperienceSettings({
      ...this.getGrandPrizeExperienceSettings(),
      ...raw,
    });
    this.publishAnimationSettings({
      ...this.currentAnimationSettings,
      grandPrizeExperience: cleanGrand,
    });
    return cleanGrand;
  }

  public publishAnimationSettings(
    raw: Partial<DrawAnimationSettings> | DrawAnimationSettings
  ): DrawAnimationSettings {
    const sanitized = sanitizeAnimationSettings({
      ...this.currentAnimationSettings,
      ...raw,
    });
    this.currentAnimationSettings = sanitized;
    this.broadcastAnimationSettings(sanitized, true);
    this.animationSettingsListeners.forEach((cb) => cb(sanitized));
    return sanitized;
  }

  private broadcastAnimationSettings(settings: DrawAnimationSettings, writeStorage: boolean) {
    if (writeStorage && typeof window !== 'undefined') {
      try {
        localStorage.setItem(ANIM_SETTINGS_KEY, JSON.stringify(settings));
        if (settings.grandPrizeExperience) {
          localStorage.setItem(
            GRAND_PRIZE_EXPERIENCE_KEY,
            JSON.stringify(settings.grandPrizeExperience)
          );
        }
      } catch {
        // Ignore storage quota
      }
    }

    this.postChannel({
      type: 'ANIMATION_SETTINGS_UPDATE',
      settings,
      timestamp: Date.now(),
    });

    if (isTauriEnvironment()) {
      import('@tauri-apps/api/event')
        .then(({ emit }) => {
          emit(TAURI_ANIM_EVENT, settings);
        })
        .catch(() => {});
    }
  }

  public subscribeAnimationSettings(
    listener: (settings: DrawAnimationSettings) => void
  ): () => void {
    this.animationSettingsListeners.add(listener);
    return () => {
      this.animationSettingsListeners.delete(listener);
    };
  }

  /**
   * Publishes an authoritative prize list change from CRM (`prizes:updated`) AFTER database persistence succeeds.
   * Also reconciles `currentPayload.prize` safely if no draw is currently rolling.
   */
  public publishPrizesUpdated(prizes: Prize[], action: string = 'update'): number {
    this.prizesRevision += 1;
    const event: PrizesUpdatedEvent = {
      revision: this.prizesRevision,
      prizes,
      action,
      timestamp: Date.now(),
    };
    this.latestPrizesEvent = event;
    this.syncFailed = false;

    // Safely reconcile prepared stage prize when not in an active rolling draw
    if (this.currentPayload.prize && !TRANSIENT_DRAW_SCENES.has(this.currentPayload.scene)) {
      const matchingActive = prizes.find(
        (p) => p.id === this.currentPayload.prize?.id && p.status !== 'archived'
      );
      if (matchingActive) {
        this.currentPayload = {
          ...this.currentPayload,
          prize: matchingActive,
          upcomingPrize: matchingActive,
          timestamp: Date.now(),
        };
        this.broadcastPayload(this.currentPayload, true);
        this.listeners.forEach((cb) => cb(this.currentPayload));
      } else if (
        this.currentPayload.scene === 'DRAW_PREPARATION' ||
        this.currentPayload.scene === 'READY'
      ) {
        // The prepared prize was deleted or archived while idle in preparation -> return stage safely to WELCOME
        this.publish('WELCOME', {
          prize: null,
          upcomingPrize: null,
          winner: null,
        });
      }
    }

    this.broadcastPrizesUpdated(event, true);
    this.prizesListeners.forEach((cb) => cb(event));
    this.notifyPrizeSyncStatusListeners();
    return this.prizesRevision;
  }

  private broadcastPrizesUpdated(event: PrizesUpdatedEvent, writeStorage: boolean) {
    if (writeStorage && typeof window !== 'undefined') {
      try {
        localStorage.setItem(PRIZES_SYNC_KEY, JSON.stringify(event));
      } catch {
        this.syncFailed = true;
      }
    }

    this.postChannel({ type: 'PRIZES_UPDATED', event });

    if (isTauriEnvironment()) {
      import('@tauri-apps/api/event')
        .then(({ emit }) => {
          emit(TAURI_PRIZES_UPDATED_EVENT, event);
        })
        .catch(() => {});
    }
  }

  /**
   * Called by the Projector (`/stage`) after it has received and applied the latest active prizes.
   */
  public acknowledgePrizesRevision(revision?: number, activeCount: number = 0): void {
    const effectiveRevision =
      typeof revision === 'number' && revision > 0 ? revision : this.prizesRevision;
    this.prizesRevision = Math.max(this.prizesRevision, effectiveRevision);
    this.ackedPrizesRevision = Math.max(this.ackedPrizesRevision, effectiveRevision);
    this.ackedActiveCount = activeCount;
    this.lastPrizesAckAt = Date.now();

    const ack: PrizesAckEvent = {
      revision: effectiveRevision,
      activeCount,
      stageWindowId: 'stage',
      timestamp: this.lastPrizesAckAt,
    };

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(PRIZES_ACK_KEY, JSON.stringify(ack));
      } catch {
        // Ignore storage quota
      }
    }

    this.postChannel({ type: 'PRIZES_ACK', ack });

    if (isTauriEnvironment()) {
      import('@tauri-apps/api/event')
        .then(({ emit }) => {
          emit(TAURI_PRIZES_ACK_EVENT, ack);
        })
        .catch(() => {});
    }
  }

  public getPrizesRevision(): number {
    return this.prizesRevision;
  }

  public getPrizeSyncStatus(): PrizeProjectorSyncStatus {
    const connected = this.isProjectorConnected();
    let state: PrizeSyncState;
    if (this.syncFailed) {
      state = 'failed';
    } else if (!connected) {
      state = 'disconnected';
    } else if (this.ackedPrizesRevision >= this.prizesRevision) {
      state = 'synced';
    } else {
      state = 'synchronizing';
    }

    return {
      state,
      localRevision: this.prizesRevision,
      ackedRevision: this.ackedPrizesRevision,
      ackedActiveCount: this.ackedActiveCount,
      lastSyncedAt: this.lastPrizesAckAt,
    };
  }

  public subscribePrizes(listener: (event: PrizesUpdatedEvent) => void): () => void {
    this.prizesListeners.add(listener);
    return () => {
      this.prizesListeners.delete(listener);
    };
  }

  public subscribePrizeSyncStatus(
    listener: (status: PrizeProjectorSyncStatus) => void
  ): () => void {
    this.prizeSyncStatusListeners.add(listener);
    return () => {
      this.prizeSyncStatusListeners.delete(listener);
    };
  }

  public getSnapshot(): StageSyncPayload {
    return this.currentPayload;
  }

  public subscribe(listener: (payload: StageSyncPayload) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public subscribeConnection(listener: (connected: boolean) => void): () => void {
    this.connectionListeners.add(listener);
    return () => {
      this.connectionListeners.delete(listener);
    };
  }

  public pingProjector(): void {
    const now = Date.now();
    if (now - this.lastPingSentAt < 800) {
      return;
    }
    this.lastPingSentAt = now;
    const stageWindowId = 'op_ping';
    this.postChannel({ type: 'STAGE_PING', stageWindowId, timestamp: now });
    if (this.isInitializedAsOperator) {
      realtimeClient.send('stage.ping', { stageWindowId, timestamp: now });
    }
    if (isTauriEnvironment()) {
      import('@tauri-apps/api/webviewWindow')
        .then(async ({ WebviewWindow }) => {
          const existing = await WebviewWindow.getByLabel('stage');
          if (existing) {
            this.recordProjectorHeartbeat();
          }
        })
        .catch(() => {});
    }
  }

  public sendStageHeartbeat(): void {
    const id = 'stage_hb';
    const ackedRev = this.ackedPrizesRevision || this.prizesRevision;
    const hbTimestamp = Date.now();
    this.postChannel({
      type: 'STAGE_PONG',
      stageWindowId: id,
      ackedPrizesRevision: ackedRev,
      activeCount: this.ackedActiveCount ?? undefined,
      timestamp: hbTimestamp,
    });
    if (!this.isInitializedAsOperator) {
      realtimeClient.send('stage.pong', {
        stageWindowId: id,
        ackedPrizesRevision: ackedRev,
        activeCount: this.ackedActiveCount ?? undefined,
        timestamp: hbTimestamp,
      });
    }
    if (isTauriEnvironment()) {
      import('@tauri-apps/api/event')
        .then(({ emit }) => {
          emit(TAURI_PONG_EVENT, {
            stageWindowId: id,
            ackedPrizesRevision: ackedRev,
            activeCount: this.ackedActiveCount ?? undefined,
          });
        })
        .catch(() => {});
    }
  }

  public isProjectorConnected(): boolean {
    return Date.now() - this.lastProjectorPongAt < 6500;
  }

  public markProjectorOpened(): void {
    this.recordProjectorHeartbeat();
  }

  public markProjectorClosed(): void {
    const wasConnected = this.isProjectorConnected();
    this.lastProjectorPongAt = 0;
    if (wasConnected) {
      this.notifyConnectionListeners(false);
    }
  }

  public requestStageClose(): void {
    this.postChannel({ type: 'CLOSE_STAGE_WINDOW', timestamp: Date.now() });
    if (isTauriEnvironment()) {
      import('@tauri-apps/api/event')
        .then(({ emit }) => {
          emit(TAURI_CLOSE_EVENT, { timestamp: Date.now() });
        })
        .catch(() => {});
    }
    this.markProjectorClosed();
  }

  public requestStageRefresh(): void {
    this.broadcastPayload(this.currentPayload, true);
    this.broadcastAnimationSettings(this.currentAnimationSettings, true);
    this.pingProjector();
  }
}

export const stageSync = new StageSyncBus();
