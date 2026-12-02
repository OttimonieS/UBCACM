import React, { useState, useEffect } from 'react';
import {
  Monitor,
  ExternalLink,
  XCircle,
  RefreshCw,
  Wifi,
  Eye,
  AlertTriangle,
  Sparkles,
  Box,
} from 'lucide-react';
import type {
  CanonicalStageScene,
  Prize,
  ProjectorConnectionState,
} from '@/types';
import {
  projectorWindow,
  type ProjectorStatusSnapshot,
} from '@/services/projectorWindow';
import { stageSync } from '@/services/stageSync';
import { Button } from '@/components/common/Button';

export interface DisplayManagementPanelProps {
  currentStageScene: CanonicalStageScene;
  activePrize?: Prize | null;
  poolSize?: number;
  sampleBibs?: string[];
  onPreviewStage?: () => void;
  compact?: boolean;
}

const CONNECTION_BADGE_STYLES: Record<
  ProjectorConnectionState,
  { label: string; dotClass: string; badgeClass: string }
> = {
  connected: {
    label: 'Connected',
    dotClass: 'bg-[#10A97D]',
    badgeClass: 'bg-[#0b241e] border-[#10A97D]/45 text-[#6ee7b7]',
  },
  launching: {
    label: 'Launching',
    dotClass: 'bg-[#38bdf8] animate-pulse',
    badgeClass: 'bg-[#0c2238] border-[#38bdf8]/45 text-[#7dd3fc]',
  },
  disconnected: {
    label: 'Disconnected',
    dotClass: 'bg-[#64748b]',
    badgeClass: 'bg-[#111b2b] border-[#25364f] text-[#94a3b8]',
  },
  closing: {
    label: 'Closing',
    dotClass: 'bg-[#f5b942] animate-pulse',
    badgeClass: 'bg-[#261e0b] border-[#f5b942]/45 text-[#fcd34d]',
  },
  error: {
    label: 'Error',
    dotClass: 'bg-[#f43f5e]',
    badgeClass: 'bg-[#2a1215] border-[#f43f5e]/45 text-[#fecdd3]',
  },
};

function formatDisplayAspectRatio(width: number, height: number): {
  label: string;
  is16By9: boolean;
} {
  if (!width || !height || width <= 0 || height <= 0) {
    return { label: 'Unknown', is16By9: false };
  }
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const d = gcd(Math.round(width), Math.round(height));
  const rw = Math.round(width) / d;
  const rh = Math.round(height) / d;
  const numeric = width / height;
  const is16By9 = Math.abs(numeric - 16 / 9) <= 0.02;
  if (rw === 8 && rh === 5) {
    return { label: '16:10', is16By9: false };
  }
  return { label: `${rw}:${rh}`, is16By9 };
}

const ACTIVE_DRAW_SCENES = new Set<CanonicalStageScene>([
  'COUNTDOWN',
  'BOX_ANIMATION',
  'NUMBER_SELECTION',
  'BOX_REVEAL',
]);

export const DisplayManagementPanel: React.FC<DisplayManagementPanelProps> = ({
  currentStageScene,
  activePrize = null,
  poolSize = 1000,
  sampleBibs = [],
  onPreviewStage,
  compact = false,
}) => {
  const [status, setStatus] = useState<ProjectorStatusSnapshot>(() =>
    projectorWindow.getSnapshot()
  );

  useEffect(() => {
    const unsub = projectorWindow.subscribe(setStatus);
    void projectorWindow.refreshMonitors();
    return unsub;
  }, []);

  const badge = CONNECTION_BADGE_STYLES[status.state];
  const selectedMonitor =
    status.monitors.find((m) => m.id === status.selectedMonitorId) ||
    status.monitors[0];
  const selectedAspect = selectedMonitor
    ? formatDisplayAspectRatio(selectedMonitor.width, selectedMonitor.height)
    : { label: 'Unknown', is16By9: true };
  const isDrawInFlight = ACTIVE_DRAW_SCENES.has(currentStageScene);

  const handleTransitionScene = (nextScene: CanonicalStageScene) => {
    if (isDrawInFlight) return;
    const snap = stageSync.getSnapshot();
    const effectivePrize = activePrize ?? snap.prize;
    stageSync.publish(nextScene, {
      prize: effectivePrize,
      upcomingPrize: effectivePrize,
      poolSize: poolSize > 0 ? poolSize : snap.poolSize,
      sampleBibs: sampleBibs.length > 0 ? sampleBibs : snap.sampleBibs,
      isPreviewSimulation: false,
    });
  };

  return (
    <section
      className="rounded-md bg-[#0D243D] border border-[#1B3654] p-4 space-y-4"
      data-testid="display-management-panel"
    >
      {/* Header & Connection Status */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1B3654] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded bg-[#091D35] border border-[#1B3654] flex items-center justify-center shrink-0">
            <Monitor className="w-4 h-4 text-[#20B8A0]" />
          </div>
          <div>
            <div className="font-mono text-[10px] tracking-wider uppercase text-[#20B8A0] font-semibold">
              Display Management · Native Tauri Fullscreen
            </div>
            <h2 className="text-sm font-semibold text-[#F5F8FC]">
              Projector Display &amp; Stage Output Controls
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="px-2.5 py-1 rounded bg-[#091D35] border border-[#1B3654] font-mono text-[11px] text-[#9BAFC2]"
            data-testid="projector-fullscreen-status"
          >
            MODE:{' '}
            <strong className="text-[#20B8A0]">
              {status.isFullscreen ? 'NATIVE FULLSCREEN' : 'WINDOWED'} · BORDERLESS
            </strong>
          </div>

          <div
            className={`px-2.5 py-1 rounded border font-mono text-xs flex items-center gap-2 ${badge.badgeClass}`}
            data-testid="projector-connection-status"
            data-connection-state={status.state}
          >
            <span className={`w-2 h-2 rounded-full ${badge.dotClass}`} />
            <span>PROJECTOR: {badge.label.toUpperCase()}</span>
          </div>
        </div>
      </div>

      {status.errorMessage && (
        <div
          className="p-3 rounded bg-red-500/10 border border-red-500/30 text-xs text-red-200 flex items-center gap-2"
          data-testid="projector-error-banner"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
          <span>{status.errorMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Monitor Selection & Resolution Details */}
        <div className="lg:col-span-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="projector-monitor-select"
              className="text-xs font-medium text-[#F5F8FC]"
            >
              Target Projector Display Monitor
            </label>
            <button
              type="button"
              onClick={() => void projectorWindow.refreshMonitors()}
              className="text-[11px] font-mono text-[#20B8A0] hover:underline cursor-pointer"
            >
              Detect Displays
            </button>
          </div>

          <select
            id="projector-monitor-select"
            data-testid="projector-monitor-select"
            value={status.selectedMonitorId}
            onChange={(e) => projectorWindow.setSelectedMonitor(e.target.value)}
            className="w-full h-9 px-3 rounded bg-[#071B32] border border-[#1B3654] text-xs text-[#F5F8FC] font-mono focus:outline-none focus:border-[#20B8A0]"
          >
            {status.monitors.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} — {m.width}×{m.height}{' '}
                {m.isPrimary ? '[PRIMARY]' : '[SECONDARY / PROJECTOR]'}
              </option>
            ))}
          </select>

          {selectedMonitor && (
            <div
              className="p-2.5 rounded bg-[#091D35] border border-[#1B3654] grid grid-cols-3 gap-2 font-mono text-[11px]"
              data-testid="selected-monitor-details"
            >
              <div>
                <div className="text-[10px] text-[#9BAFC2]">RESOLUTION</div>
                <div className="text-[#F5F8FC] font-semibold">
                  {selectedMonitor.width} × {selectedMonitor.height}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#9BAFC2]">ROLE</div>
                <div
                  className={
                    selectedMonitor.isPrimary
                      ? 'text-[#F5B942] font-semibold'
                      : 'text-[#20B8A0] font-semibold'
                  }
                >
                  {selectedMonitor.isPrimary ? 'Primary Display' : 'Secondary Display'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#9BAFC2]">SCALE / ASPECT</div>
                <div
                  className={`font-semibold ${selectedAspect.is16By9 ? 'text-[#F5F8FC]' : 'text-[#F5B942]'}`}
                >
                  {Math.round(selectedMonitor.scaleFactor * 100)}% ({selectedAspect.label})
                </div>
              </div>
            </div>
          )}

          {selectedMonitor && !selectedAspect.is16By9 && (
            <div
              className="p-2.5 rounded bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-200 flex items-start gap-2"
              data-testid="projector-aspect-warning"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
              <span>
                Aspect ratio mismatch detected: {selectedMonitor.width}×{selectedMonitor.height} (
                {selectedAspect.label}) is not 16:9. Stage output will preserve hardware mode without
                forcing unsupported resolutions.
              </span>
            </div>
          )}
        </div>

        {/* Right: Primary & Secondary Projector Lifecycle Controls */}
        <div className="lg:col-span-7 space-y-3">
          <div className="text-xs font-medium text-[#F5F8FC]">
            Projector Window Lifecycle Controls
          </div>

          {/* Primary Actions: LAUNCH PROJECTOR & CLOSE PROJECTOR */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              leftIcon={<ExternalLink className="w-3.5 h-3.5" />}
              onClick={() => void projectorWindow.launchProjector()}
              data-testid="launch-projector-btn"
            >
              LAUNCH PROJECTOR
            </Button>

            <Button
              variant="destructive"
              size="sm"
              leftIcon={<XCircle className="w-3.5 h-3.5" />}
              disabled={status.state === 'disconnected' || status.state === 'closing'}
              onClick={() => void projectorWindow.closeProjector()}
              data-testid="close-projector-btn"
            >
              CLOSE PROJECTOR
            </Button>

            {/* Secondary Actions: PREVIEW STAGE, REFRESH DISPLAY, RECONNECT DISPLAY */}
            {onPreviewStage && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Eye className="w-3.5 h-3.5" />}
                onClick={onPreviewStage}
                data-testid="preview-stage-btn"
              >
                PREVIEW STAGE
              </Button>
            )}

            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => projectorWindow.refreshDisplay()}
              data-testid="refresh-display-btn"
            >
              REFRESH DISPLAY
            </Button>

            <Button
              variant="tertiary"
              size="sm"
              leftIcon={<Wifi className="w-3.5 h-3.5" />}
              onClick={() => void projectorWindow.reconnectDisplay()}
              data-testid="reconnect-display-btn"
            >
              RECONNECT DISPLAY
            </Button>
          </div>

          {/* Context-Valid Presentation State Controls */}
          {!compact && (
            <div className="pt-2.5 border-t border-[#1B3654] flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-[#9BAFC2]">
                STAGE SCENE:{' '}
                <strong className="text-[#F5F8FC]">{currentStageScene}</strong>
              </span>

              <div
                className="flex flex-wrap items-center gap-1.5"
                data-testid="presentation-state-controls"
              >
                <button
                  type="button"
                  disabled={isDrawInFlight || currentStageScene === 'WELCOME'}
                  onClick={() => handleTransitionScene('WELCOME')}
                  data-testid="scene-btn-welcome"
                  className={`px-2.5 py-1 rounded font-mono text-[11px] border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    currentStageScene === 'WELCOME'
                      ? 'bg-[#20B8A0]/15 border-[#20B8A0] text-[#20B8A0]'
                      : 'bg-[#091D35] border-[#1B3654] text-[#9BAFC2] hover:text-[#F5F8FC] hover:border-[#25476B]'
                  }`}
                >
                  Welcome Screen
                </button>

                <button
                  type="button"
                  disabled={
                    isDrawInFlight ||
                    currentStageScene === 'DRAW_PREPARATION' ||
                    currentStageScene === 'READY'
                  }
                  onClick={() => handleTransitionScene('DRAW_PREPARATION')}
                  data-testid="scene-btn-preparation"
                  className={`px-2.5 py-1 rounded font-mono text-[11px] border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 ${
                    currentStageScene === 'DRAW_PREPARATION' ||
                    currentStageScene === 'READY'
                      ? 'bg-[#20B8A0]/15 border-[#20B8A0] text-[#20B8A0]'
                      : 'bg-[#091D35] border-[#1B3654] text-[#9BAFC2] hover:text-[#F5F8FC] hover:border-[#25476B]'
                  }`}
                >
                  <Box className="w-3 h-3" />
                  <span>Prize Intro / Box Ready</span>
                </button>

                <button
                  type="button"
                  disabled={isDrawInFlight || currentStageScene === 'FINAL_CELEBRATION'}
                  onClick={() => handleTransitionScene('FINAL_CELEBRATION')}
                  data-testid="scene-btn-final-ceremony"
                  className={`px-2.5 py-1 rounded font-mono text-[11px] border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 ${
                    currentStageScene === 'FINAL_CELEBRATION'
                      ? 'bg-[#20B8A0]/15 border-[#20B8A0] text-[#20B8A0]'
                      : 'bg-[#091D35] border-[#1B3654] text-[#9BAFC2] hover:text-[#F5F8FC] hover:border-[#25476B]'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Final Ceremony</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
