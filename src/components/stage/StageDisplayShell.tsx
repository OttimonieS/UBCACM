import React, { useState, useEffect, useMemo } from 'react';
import { BcaStageDisplay } from './bca/BcaStageDisplay';
import type {
  StageScene,
  Prize,
  DrawRecord,
  WinningCandidate,
  StageSyncPayload,
  DrawAnimationSettings,
} from '@/types';
import { StorageService } from '@/services/storage';
import { getAuthToken } from '@/services/apiClient';
import { startProjectorStageBridge } from '@/services/stageLanBridge';
import { stageSync, normalizeStageScene } from '@/services/stageSync';
import { projectorWindow } from '@/services/projectorWindow';
import {
  sanitizeAnimationSettings,
  sanitizeStageBranding,
} from '@/constants/animationSettings';

export interface StageDisplayShellProps {
  onBackToDashboard?: () => void;
  initialScene?: StageScene;
  initialPrize?: Prize | null;
  initialWinner?: WinningCandidate | null;
}

const ACTIVE_SNAPSHOT_SCENES = new Set([
  'COUNTDOWN',
  'BOX_ANIMATION',
  'NUMBER_SELECTION',
  'BOX_REVEAL',
]);

export const StageDisplayShell: React.FC<StageDisplayShellProps> = ({
  initialScene,
  initialPrize = null,
  initialWinner = null,
}) => {
  const [syncState, setSyncState] = useState<StageSyncPayload>(() => {
    const base = stageSync.initStageDisplay();
    if (initialScene) {
      return {
        ...base,
        scene: normalizeStageScene(initialScene),
        prize: initialPrize ?? base.prize,
        winner: initialWinner ?? base.winner,
      };
    }
    return base;
  });

  const [liveAnimationSettings, setLiveAnimationSettings] = useState<DrawAnimationSettings>(() =>
    stageSync.getAnimationSettings()
  );
  const [confirmedWinners, setConfirmedWinners] = useState<DrawRecord[]>([]);

  useEffect(() => {
    const refreshPublicStageData = () => {
      Promise.all([
        StorageService.getStagePublicData(),
        StorageService.getSettings(),
        getAuthToken() ? StorageService.getDrawHistory() : Promise.resolve(null),
      ])
        .then(([pub, dbSettings, authedHistory]) => {
          const winners = (authedHistory ?? pub.confirmed_winners).filter(
            (d) => d.draw_status === 'confirmed'
          );
          setConfirmedWinners(winners);
          if (dbSettings.animation_settings) {
            setLiveAnimationSettings(sanitizeAnimationSettings(dbSettings.animation_settings));
          }
          setSyncState((prev) => {
            const nextPoolSize = prev.poolSize > 0 ? prev.poolSize : pub.eligible_pool_count;
            const nextSampleBibs =
              prev.sampleBibs && prev.sampleBibs.length > 0
                ? prev.sampleBibs
                : pub.sample_bibs.slice(0, 240);
            if (nextPoolSize === prev.poolSize && nextSampleBibs === prev.sampleBibs) {
              return prev;
            }
            return {
              ...prev,
              poolSize: nextPoolSize,
              sampleBibs: nextSampleBibs,
            };
          });
        })
        .catch(() => {});
    };

    const unsubState = stageSync.subscribe((nextPayload) => {
      setSyncState(nextPayload);
      if (ACTIVE_SNAPSHOT_SCENES.has(nextPayload.scene) && nextPayload.animationSettingsSnapshot) {
        setLiveAnimationSettings(sanitizeAnimationSettings(nextPayload.animationSettingsSnapshot));
      }
      if (
        nextPayload.scene === 'WINNER_CONFIRMED' ||
        nextPayload.scene === 'FINAL_CELEBRATION'
      ) {
        StorageService.getStagePublicData()
          .then((pub) => {
            setConfirmedWinners(
              pub.confirmed_winners.filter((d) => d.draw_status === 'confirmed')
            );
          })
          .catch(() => {});
      }
    });

    const unsubAnim = stageSync.subscribeAnimationSettings((nextSettings) => {
      setLiveAnimationSettings(nextSettings);
    });

    refreshPublicStageData();
    const unsubLanBridge = startProjectorStageBridge({
      onStageDataRefreshNeeded: refreshPublicStageData,
      onSettingsUpdated: refreshPublicStageData,
    });

    stageSync.sendStageHeartbeat();
    const hb = window.setInterval(() => {
      stageSync.sendStageHeartbeat();
    }, 2500);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || (e.altKey && e.key === 'F4')) {
        e.preventDefault();
        void projectorWindow.closeProjector();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      unsubState();
      unsubAnim();
      unsubLanBridge();
      window.clearInterval(hb);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Freeze animation settings snapshot ONLY during active rolling draw scenes so WELCOME/idle always honors live settings
  const effectiveAnimationSettings = useMemo<DrawAnimationSettings>(() => {
    if (
      !syncState.isPreviewSimulation &&
      ACTIVE_SNAPSHOT_SCENES.has(syncState.scene) &&
      syncState.animationSettingsSnapshot
    ) {
      return sanitizeAnimationSettings(syncState.animationSettingsSnapshot);
    }
    return liveAnimationSettings;
  }, [syncState.scene, syncState.animationSettingsSnapshot, syncState.isPreviewSimulation, liveAnimationSettings]);

  const liveBrandingSettings = useMemo(
    () => sanitizeStageBranding(liveAnimationSettings),
    [liveAnimationSettings]
  );

  return (
    <BcaStageDisplay
      currentScene={syncState.scene}
      activePrize={syncState.upcomingPrize ?? syncState.prize}
      poolSize={syncState.poolSize}
      countdown={syncState.countdown}
      drawNumber={syncState.drawNumber}
      totalDrawsForPrize={syncState.totalDrawsForPrize}
      completedDrawsForPrize={syncState.completedDrawsForPrize}
      sampleBibs={syncState.sampleBibs}
      winner={syncState.winner}
      winners={syncState.winners ?? syncState.multiWinnersQueue}
      allConfirmedWinners={confirmedWinners}
      animationSettings={effectiveAnimationSettings}
      brandingSettings={liveBrandingSettings}
      isPreviewSimulation={syncState.isPreviewSimulation}
      previewRunNonce={
        syncState.replayNonce
          ? syncState.replayNonce
          : syncState.isPreviewSimulation
            ? syncState.sequenceId
            : 0
      }
      isPaused={syncState.isPaused}
      celebrationAction={syncState.celebrationAction}
      celebrationNonce={syncState.celebrationNonce}
      celebrationOrigin={syncState.celebrationOrigin ?? null}
      celebrationIsGrand={syncState.celebrationIsGrand}
      liveEffectOverrides={syncState.liveEffectOverrides}
      orbitalShowcaseTierFilter={syncState.orbitalShowcaseTierFilter ?? null}
    />
  );
};
