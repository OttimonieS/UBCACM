import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Monitor,
  RefreshCw,
  Sliders,
  Tv,
  Zap,
} from 'lucide-react';
import { Button } from '@/components/common/Button';
import { ConnectionSettingsModal } from '@/components/common/NetworkConnectionWidget';
import { CentralServerStatusCard } from '@/components/operator/CentralServerStatusCard';
import { DisplayManagementPanel } from '@/components/operator/DisplayManagementPanel';
import { Badge, Panel, PanelBody, PanelHeader } from '@/components/ui';
import { projectorWindow, type ProjectorStatusSnapshot } from '@/services/projectorWindow';
import type { CanonicalStageScene, OperatorRoute, Prize } from '@/types';

interface DisplayManagementPageProps {
  currentStageScene: CanonicalStageScene;
  activePrize?: Prize | null;
  onNavigate?: (route: OperatorRoute) => void;
}

export const DisplayManagementPage: React.FC<DisplayManagementPageProps> = ({
  currentStageScene,
  activePrize = null,
  onNavigate,
}) => {
  const [snap, setSnap] = useState<ProjectorStatusSnapshot>(() => projectorWindow.getSnapshot());
  const [connModalOpen, setConnModalOpen] = useState(false);

  useEffect(() => {
    void projectorWindow.refreshMonitors();
    return projectorWindow.subscribe(setSnap);
  }, []);

  return (
    <div className="max-w-[1600px] mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-[#F5F8FC] tracking-tight">
            Display Management
          </h1>
          <p className="text-xs text-[#9BAFC2] mt-0.5">
            Configure target external display, monitor projector lifecycle, and verify stage synchronization.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onNavigate && (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onNavigate('/operator/settings')}
                leftIcon={<Sliders className="w-3.5 h-3.5" />}
              >
                Presentation Settings
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => onNavigate('/operator/draw')}
                leftIcon={<Zap className="w-3.5 h-3.5" />}
              >
                Live Draw Controls
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Main Projector Lifecycle Panel */}
      <DisplayManagementPanel
        currentStageScene={currentStageScene}
        activePrize={activePrize}
        onPreviewStage={onNavigate ? () => onNavigate('/operator/settings') : undefined}
      />

      {/* Secondary Info Grid: Monitor Inventory + Projector Readiness */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel className="lg:col-span-7">
          <PanelHeader
            title={`Detected Displays (${snap.monitors.length})`}
            subtitle="Click any detected display below to set it as the projector target."
            action={
              <Button
                variant="tertiary"
                size="xs"
                onClick={() => void projectorWindow.refreshMonitors()}
                leftIcon={<RefreshCw className="w-3 h-3" />}
              >
                Refresh Monitors
              </Button>
            }
          />
          <PanelBody className="space-y-2">
            {snap.monitors.map((m) => {
              const isSelected = snap.selectedMonitorId === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => projectorWindow.setSelectedMonitor(m.id)}
                  className={`w-full text-left px-3 py-2.5 rounded border transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                    isSelected
                      ? 'bg-[#20B8A0]/10 border-[#20B8A0]/50'
                      : 'bg-[#091D35] border-[#1B3654] hover:border-[#25476B]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Monitor
                      className={`w-4 h-4 shrink-0 ${
                        isSelected ? 'text-[#20B8A0]' : 'text-[#9BAFC2]'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#F5F8FC] truncate">
                        {m.name}
                      </div>
                      <div className="text-[11px] font-mono text-[#9BAFC2]">
                        {m.width} × {m.height} · Offset ({m.x}, {m.y}) ·{' '}
                        {Math.round(m.scaleFactor * 100)}% DPI
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge tone={m.isPrimary ? 'gold' : 'blue'}>
                      {m.isPrimary ? 'Primary' : 'Projector'}
                    </Badge>
                    {isSelected && <Badge tone="teal">Selected</Badge>}
                  </div>
                </button>
              );
            })}
          </PanelBody>
        </Panel>

        <Panel className="lg:col-span-5">
          <PanelHeader
            title="Projector Calibration & Troubleshooting"
            subtitle="Pre-show operational verification checklist."
          />
          <PanelBody className="space-y-2.5 text-xs text-[#9BAFC2]">
            <div className="flex items-start gap-2.5 p-2.5 rounded bg-[#091D35] border border-[#1B3654]">
              <Tv className="w-4 h-4 text-[#20B8A0] shrink-0 mt-0.5" />
              <div>
                <div className="font-medium text-[#F5F8FC]">Extended Desktop Mode</div>
                <div className="text-[11px] mt-0.5">
                  Ensure OS display settings are set to Extended (not Duplicate) so the CRM Operator window stays private on the laptop while `/stage` runs fullscreen on the projector.
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2.5 p-2.5 rounded bg-[#091D35] border border-[#1B3654]">
              <CheckCircle2 className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
              <div>
                <div className="font-medium text-[#F5F8FC]">Auto-Scaling Architecture</div>
                <div className="text-[11px] mt-0.5">
                  `/stage` automatically adapts layout geometry across 1080p, 1440p, and 4K displays using shared coordinate transforms.
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2.5 p-2.5 rounded bg-[#091D35] border border-[#1B3654]">
              <RefreshCw className="w-4 h-4 text-[#F5B942] shrink-0 mt-0.5" />
              <div>
                <div className="font-medium text-[#F5F8FC]">HDMI / Cable Reconnect Recovery</div>
                <div className="text-[11px] mt-0.5">
                  If the projector loses signal or drifts after standby, click{' '}
                  <span className="text-[#F5F8FC] font-mono">Detect Displays</span> and{' '}
                  <span className="text-[#F5F8FC] font-mono">Reconnect Display</span>.
                </div>
              </div>
            </div>
          </PanelBody>
        </Panel>
      </div>

      {/* Multi-Device Central Server, LAN URLs & Database Backups */}
      <CentralServerStatusCard onOpenConnectionSettings={() => setConnModalOpen(true)} />

      <ConnectionSettingsModal
        open={connModalOpen}
        onClose={() => setConnModalOpen(false)}
      />
    </div>
  );
};
