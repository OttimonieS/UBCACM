import React, { useCallback, useEffect, useState } from 'react';
import { LogOut, ArrowLeft, Wifi, WifiOff } from 'lucide-react';
import { PrizeWinnerOverviewPage } from '@/components/stage/bca/PrizeWinnerOverviewPage';
import {
  useIdle,
  useStageScale,
  useViewportExpansion,
} from '@/components/stage/bca/useStage';
import {
  DEFAULT_ANIMATION_SETTINGS,
  sanitizeAnimationSettings,
} from '@/constants/animationSettings';
import { subscribeConnectivity, type ConnectivitySnapshot } from '@/services/apiClient';
import { authService } from '@/services/auth';
import { realtimeClient } from '@/services/realtimeClient';
import { StorageService } from '@/services/storage';
import { StageBrandBackdrop } from '@/components/common/StageBrandBackdrop';
import type {
  DrawAnimationSettings,
  DrawRecord,
  OperatorRoute,
  Prize,
} from '@/types';

export interface ResultsOverviewBoardPageProps {
  onLogout: () => void;
  onNavigate?: (route: OperatorRoute) => void;
}

/**
 * Standalone authenticated display view for the `overview_viewer` account (`overview`).
 * Displays the live Prize & Winner Overview ("HASIL UNDIAN & DAFTAR HADIAH") full-screen
 * with real-time WebSocket updates and a minimal sign-out / back bar on pointer activity.
 */
export const ResultsOverviewBoardPage: React.FC<ResultsOverviewBoardPageProps> = ({
  onLogout,
  onNavigate,
}) => {
  const currentUser = authService.getCurrentUser();
  const scale = useStageScale();
  const viewportExpansion = useViewportExpansion(scale);
  const isIdle = useIdle(3000);

  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [confirmedWinners, setConfirmedWinners] = useState<DrawRecord[]>([]);
  const [eligiblePoolCount, setEligiblePoolCount] = useState<number>(0);
  const [preparedPrize, setPreparedPrize] = useState<Prize | null>(null);
  const [animationSettings, setAnimationSettings] = useState<DrawAnimationSettings>(
    DEFAULT_ANIMATION_SETTINGS
  );
  const [connectivity, setConnectivity] = useState<ConnectivitySnapshot>({
    status: 'connecting',
    serverUrl: '',
    lastError: null,
    lastSuccessAt: null,
    lastLatencyMs: null,
  });

  const loadBoardData = useCallback(async () => {
    try {
      const [prizeRows, publicData, dbSettings, stageState] = await Promise.all([
        StorageService.getActiveShowcasePrizes(),
        StorageService.getStagePublicData(),
        StorageService.getSettings(),
        StorageService.getStageState().catch(() => null),
      ]);

      setPrizes(prizeRows.filter((p) => p.status !== 'archived'));
      setConfirmedWinners(
        (publicData.confirmed_winners ?? []).filter(
          (d) => d.draw_status === 'confirmed' && d.call_status !== 'skipped'
        )
      );
      setEligiblePoolCount(publicData.eligible_pool_count);
      if (dbSettings.animation_settings) {
        setAnimationSettings(sanitizeAnimationSettings(dbSettings.animation_settings));
      }
      if (stageState?.payload) {
        setPreparedPrize(
          stageState.payload.upcomingPrize ?? stageState.payload.prize ?? null
        );
      }
    } catch {
      // Transient network errors keep showing last verified state until reconnect
    }
  }, []);

  useEffect(() => {
    const unsubConn = subscribeConnectivity(setConnectivity);
    realtimeClient.connect(currentUser?.role || 'overview_viewer');
    void loadBoardData();

    const unsubWs = realtimeClient.subscribeMany(
      [
        'prize.updated',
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
        'settings.updated',
        'stage.state_updated',
        '__reconnected__',
      ],
      () => {
        void loadBoardData();
      }
    );

    return () => {
      unsubConn();
      unsubWs();
    };
  }, [currentUser?.role, loadBoardData]);

  return (
    <div
      className={`stage-viewport is-brand-welcome ${isIdle ? 'is-idle' : ''}`}
      data-testid="results-overview-board-page"
    >
      {/* Full-viewport fallback Stage backdrop behind scaled 1920x1080 canvas */}
      <StageBrandBackdrop position="absolute" variant="stage" />
      <div
        className="stage is-brand-welcome-active"
        style={
          {
            '--stage-scale': scale,
            '--stage-extra-x': `${viewportExpansion.extraX}px`,
            '--stage-extra-y': `${viewportExpansion.extraY}px`,
            transform: `translate(-50%, -50%) scale(${scale})`,
          } as React.CSSProperties
        }
      >
        <div className="scene-area">
          <div className="scene">
            <PrizeWinnerOverviewPage
              prizes={prizes}
              confirmedWinners={confirmedWinners}
              eligiblePoolCount={eligiblePoolCount}
              preparedPrize={preparedPrize}
              animationSettings={animationSettings}
              isPaused={false}
            />
          </div>
        </div>
      </div>

      {/* Discreet account controls visible on mouse activity */}
      <div
        className={`fixed bottom-4 right-4 z-50 flex items-center gap-2 transition-opacity duration-300 ${
          isIdle ? 'opacity-0 pointer-events-none' : 'opacity-95'
        }`}
      >
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-mono border backdrop-blur-md ${
            connectivity.status === 'offline'
              ? 'bg-red-950/85 border-red-400/50 text-red-100'
              : 'bg-[#071B32]/85 border-[#20B8A0]/45 text-[#F5F8FC]'
          }`}
        >
          {connectivity.status === 'offline' ? (
            <WifiOff className="w-3.5 h-3.5 text-red-300" />
          ) : (
            <Wifi className="w-3.5 h-3.5 text-[#20B8A0]" />
          )}
          <span>{currentUser?.username || 'overview'}</span>
        </span>

        {currentUser?.role === 'crm_operator' && onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('/operator/dashboard')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0D243D]/90 hover:bg-[#005BAC] text-[#F5F8FC] border border-[#20B8A0]/45 backdrop-blur-md cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>CRM</span>
          </button>
        )}

        <button
          type="button"
          onClick={onLogout}
          data-testid="overview-board-logout-btn"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#071B32]/90 hover:bg-red-700/90 text-[#F5F8FC] border border-slate-600/60 backdrop-blur-md cursor-pointer transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );
};

export default ResultsOverviewBoardPage;
