import type { Prize, StageSyncPayload } from '@/types';
import { realtimeClient } from './realtimeClient';
import { stageSync } from './stageSync';
import { StorageService } from './storage';

let lastAppliedKey = '';

function payloadSignature(payload: StageSyncPayload): string {
  const snap = payload.animationSettingsSnapshot;
  const slideSig = snap
    ? `${snap.slideshowEnableBrandWelcome ? 1 : 0}${snap.slideshowEnableOrbitalShowcase ? 1 : 0}${snap.slideshowEnableOverview ? 1 : 0}${snap.slideshowEnablePage2 ? 1 : 0}:${snap.slideshowPageOrder ?? ''}`
    : '';
  return `${payload.scene}:${payload.sessionId ?? ''}:${payload.sequenceId ?? ''}:${payload.timestamp}:${payload.countdown ?? ''}:${payload.winner?.drawId ?? ''}:${payload.prize?.id ?? ''}:${payload.activeWelcomeSlide ?? ''}:${payload.slideshowManualNonce ?? ''}:${payload.orbitalShowcaseTierFilter ?? ''}:${snap?.animationPreset ?? ''}:${slideSig}`;
}

export function startOperatorStageBridge(): () => void {
  realtimeClient.connect('crm_operator');

  const localSessionId = stageSync.getSessionId();
  let lastForwardedSig = '';

  // Only forward authoritative state updates emitted by THIS Operator session
  const unsubLocalStage = stageSync.subscribe((payload) => {
    if (payload.sessionId && payload.sessionId !== localSessionId) {
      return;
    }
    const sig = payloadSignature(payload);
    if (sig === lastForwardedSig) return;
    lastForwardedSig = sig;
    void StorageService.saveStageState(payload).catch(() => {
      // Offline status indicator surfaces connection failures via apiClient
    });
  });

  let hadWsProjector = false;
  const applyConnectedClientsPresence = (data: unknown) => {
    const clients = (data as { connected_clients?: Array<{ role?: string }> } | null)
      ?.connected_clients;
    if (!Array.isArray(clients)) return;
    const hasProjector = clients.some((c) => c?.role === 'projector');
    if (hasProjector) {
      hadWsProjector = true;
      stageSync.markProjectorOpened();
    } else if (hadWsProjector) {
      hadWsProjector = false;
      stageSync.markProjectorClosed();
      stageSync.pingProjector();
    }
  };

  const unsubPong = realtimeClient.subscribe('stage.pong', () => {
    hadWsProjector = true;
    stageSync.markProjectorOpened();
  });

  const unsubWelcome = realtimeClient.subscribe('connection.welcome', (ev) => {
    applyConnectedClientsPresence(ev.data);
    stageSync.pingProjector();
  });

  const unsubClients = realtimeClient.subscribe('clients.updated', (ev) => {
    applyConnectedClientsPresence(ev.data);
  });

  let lastWsState = realtimeClient.getStatus().state;
  const unsubWsStatus = realtimeClient.subscribeStatus((snap) => {
    const prev = lastWsState;
    lastWsState = snap.state;
    if (snap.state === prev) {
      return;
    }
    if (snap.state === 'disconnected' && hadWsProjector) {
      hadWsProjector = false;
      stageSync.markProjectorClosed();
      stageSync.pingProjector();
    } else if (snap.state === 'connected') {
      stageSync.pingProjector();
    }
  });

  if (realtimeClient.getStatus().state === 'connected') {
    stageSync.pingProjector();
  }

  const unsubAck = realtimeClient.subscribe<{ revision?: number; activeCount?: number }>(
    'prizes.ack',
    (env) => {
      stageSync.acknowledgePrizesRevision(env.data?.revision, env.data?.activeCount ?? 0);
    }
  );

  const unsubSettings = realtimeClient.subscribe('settings.updated', () => {
    void StorageService.getSettings()
      .then((s) => {
        if (s?.animation_settings) {
          stageSync.publishAnimationSettings(s.animation_settings);
        }
      })
      .catch(() => {});
  });

  return () => {
    unsubLocalStage();
    unsubPong();
    unsubWelcome();
    unsubClients();
    unsubWsStatus();
    unsubAck();
    unsubSettings();
  };
}

export function startProjectorStageBridge(options?: {
  onStageDataRefreshNeeded?: () => void;
  onSettingsUpdated?: () => void;
  onPrizesUpdated?: (prizes?: Prize[]) => void;
}): () => void {
  realtimeClient.connect('projector');

  let lastRemoteSessionId = '';
  let lastRemoteTimestamp = 0;

  const applyRemotePayload = (raw: StageSyncPayload | null | undefined) => {
    if (!raw || !raw.scene) return;
    if (
      raw.sessionId &&
      raw.sessionId === lastRemoteSessionId &&
      typeof raw.timestamp === 'number' &&
      raw.timestamp < lastRemoteTimestamp
    ) {
      return;
    }
    const sig = payloadSignature(raw);
    if (sig === lastAppliedKey) return;
    lastAppliedKey = sig;
    if (raw.sessionId) {
      lastRemoteSessionId = raw.sessionId;
    }
    if (typeof raw.timestamp === 'number') {
      lastRemoteTimestamp = raw.timestamp;
    }
    stageSync.applyRemoteStageState(raw);
  };

  // Initial authoritative stage state fetch on projector load
  void StorageService.getStageState()
    .then((res) => {
      if (res?.payload) {
        applyRemotePayload(res.payload);
      }
    })
    .catch(() => {});

  const unsubWelcome = realtimeClient.subscribe<{ stage_state?: StageSyncPayload | null }>(
    'connection.welcome',
    (env) => {
      if (env.data?.stage_state) {
        applyRemotePayload(env.data.stage_state);
      }
      realtimeClient.send('stage.pong', { timestamp: Date.now() });
    }
  );

  const unsubStateUpdated = realtimeClient.subscribe<{ payload?: StageSyncPayload }>(
    'stage.state_updated',
    (env) => {
      if (env.data?.payload) {
        applyRemotePayload(env.data.payload);
      }
    }
  );

  const unsubPing = realtimeClient.subscribe('stage.ping', () => {
    stageSync.sendStageHeartbeat();
  });

  const unsubSettings = realtimeClient.subscribe('settings.updated', () => {
    void StorageService.getSettings()
      .then((s) => {
        if (s?.animation_settings) {
          stageSync.publishAnimationSettings(s.animation_settings);
        }
        options?.onSettingsUpdated?.();
      })
      .catch(() => {});
  });

  const unsubPrizes = realtimeClient.subscribe<{ prizes?: Prize[] }>('prize.updated', (env) => {
    if (Array.isArray(env.data?.prizes)) {
      stageSync.publishPrizesUpdated(env.data.prizes, 'remote-ws');
    }
    options?.onPrizesUpdated?.(env.data?.prizes);
    options?.onStageDataRefreshNeeded?.();
  });

  const unsubDomainData = realtimeClient.subscribeMany(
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
    (env) => {
      if (options?.onStageDataRefreshNeeded) {
        options.onStageDataRefreshNeeded();
      }
      if (env.event === '__reconnected__') {
        void StorageService.getStageState()
          .then((res) => {
            if (res?.payload) applyRemotePayload(res.payload);
          })
          .catch(() => {});
      }
    }
  );

  return () => {
    unsubWelcome();
    unsubStateUpdated();
    unsubPing();
    unsubSettings();
    unsubPrizes();
    unsubDomainData();
  };
}
