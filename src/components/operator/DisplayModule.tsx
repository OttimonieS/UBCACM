import React, { useState } from 'react';
import { Tv, Monitor, Maximize, ExternalLink, CheckCircle2 } from 'lucide-react';
import type { StageScene } from '@/types';
import { soundEngine } from '@/services/audio';

interface DisplayModuleProps {
  onSyncStageScene?: (scene: StageScene) => void;
  onOpenStageWindow?: () => void;
  isStageWindowOpen?: boolean;
}

export const DisplayModule: React.FC<DisplayModuleProps> = ({
  onSyncStageScene,
  onOpenStageWindow,
  isStageWindowOpen = false,
}) => {
  const [selectedScene, setSelectedScene] = useState<StageScene>('STANDBY');

  const scenes: { id: StageScene; label: string; desc: string }[] = [
    { id: 'STANDBY', label: 'Scene 00: Ceremony Standby', desc: 'Olympic emblem, status, and running track' },
    { id: 'OPENING', label: 'Scene 01: Opening Ceremony', desc: 'Dark cinematic start, spotlights, title reveal' },
    { id: 'PRIZE_REVEAL', label: 'Scene 02: Prize Introduction', desc: 'Prize category, 3D trophy highlight' },
    { id: 'COUNTDOWN', label: 'Scene 03: Live Countdown', desc: 'Audience countdown 3-2-1 with audio sync' },
    { id: 'DRAWING', label: 'Scene 04: Digital Number Roll', desc: 'Accelerating number tunnel on running track' },
    { id: 'REVEAL', label: 'Scene 05: The Grand Reveal', desc: 'Massive winning bib number spotlight' },
    { id: 'WINNER_CONFIRMATION', label: 'Scene 06: Winner Podium', desc: 'Congratulations banner and verified status' },
    { id: 'FINAL_CELEBRATION', label: 'Scene 07: Championship Finale', desc: 'Gold confetti, all winners honor roll' },
  ];

  const handleTriggerScene = (scene: StageScene) => {
    soundEngine.playClick();
    setSelectedScene(scene);
    if (onSyncStageScene) {
      onSyncStageScene(scene);
    }
  };

  const handleToggleFullscreen = () => {
    soundEngine.playClick();
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch((err) => {
        console.warn('Error enabling fullscreen:', err);
      });
    } else {
      document.exitFullscreen().catch((err) => {
        console.warn('Error exiting fullscreen:', err);
      });
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="p-6 rounded-2xl bg-[#0c101a] border border-[#1e2538] space-y-6">
        <div className="flex items-center justify-between border-b border-[#1e2538] pb-4">
          <div>
            <h3 className="font-serif font-bold text-base text-white flex items-center gap-2">
              <Tv className="w-5 h-5 text-[#fed22d]" />
              <span>Multi-Monitor & Stage Screen Topology</span>
            </h3>
            <p className="text-xs text-neutral-400 mt-0.5">
              Control audience video walls and test cinematic scene transitions in real time.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleToggleFullscreen}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#141926] border border-[#26314c] text-xs text-neutral-200 hover:text-white hover:border-[#d4af37]/60"
            >
              <Maximize className="w-3.5 h-3.5 text-[#ffd54f]" />
              <span>Toggle Fullscreen</span>
            </button>

            {onOpenStageWindow && (
              <button
                onClick={onOpenStageWindow}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#aa820a] text-black font-semibold text-xs tracking-wide shadow-md hover:brightness-110"
              >
                <ExternalLink className="w-3.5 h-3.5 text-black" />
                <span>{isStageWindowOpen ? 'Focus Stage Screen' : 'Launch Stage Screen'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Monitor Status Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-xl bg-[#111522] border border-[#232b40] flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-[10px] font-mono text-neutral-400 uppercase">Screen 1</span>
              <div className="font-bold text-white flex items-center gap-2">
                <Monitor className="w-4 h-4 text-emerald-400" />
                Operator Control Dashboard
              </div>
              <div className="text-neutral-500 font-mono text-[11px]">Active Control Console</div>
            </div>
            <span className="px-2 py-0.5 rounded bg-emerald-950/40 text-emerald-400 border border-emerald-600/30 font-mono text-[10px]">
              ONLINE
            </span>
          </div>

          <div className="p-4 rounded-xl bg-[#111522] border border-[#232b40] flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-[10px] font-mono text-neutral-400 uppercase">Screen 2</span>
              <div className="font-bold text-white flex items-center gap-2">
                <Tv className="w-4 h-4 text-[#fed22d]" />
                Audience Stage Display
              </div>
              <div className="text-neutral-500 font-mono text-[11px]">16:9 LED Video Wall Output</div>
            </div>
            <span
              className={`px-2 py-0.5 rounded font-mono text-[10px] border ${
                isStageWindowOpen
                  ? 'bg-emerald-950/40 text-emerald-400 border-emerald-600/30'
                  : 'bg-[#182030] text-neutral-400 border-[#2b354d]'
              }`}
            >
              {isStageWindowOpen ? 'SYNC ACTIVE' : 'AVAILABLE'}
            </span>
          </div>
        </div>

        {/* Scene Test Matrix */}
        <div className="space-y-3 pt-2">
          <label className="block text-xs font-mono uppercase text-neutral-400">
            Direct Scene Override Matrix
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {scenes.map((s) => {
              const isCurrent = selectedScene === s.id;
              return (
                <button
                  key={s.id}
                  onClick={() => handleTriggerScene(s.id)}
                  className={`p-3.5 rounded-xl border text-left transition-all flex items-start justify-between ${
                    isCurrent
                      ? 'bg-[#151c2e] border-[#d4af37] shadow-[0_0_15px_rgba(212,175,55,0.2)]'
                      : 'bg-[#10141f] border-[#222a3d] hover:border-[#d4af37]/50'
                  }`}
                >
                  <div className="space-y-1">
                    <div
                      className={`text-xs font-bold font-serif ${
                        isCurrent ? 'text-[#ffd54f]' : 'text-neutral-200'
                      }`}
                    >
                      {s.label}
                    </div>
                    <p className="text-[11px] text-neutral-400 leading-relaxed">{s.desc}</p>
                  </div>
                  {isCurrent && <CheckCircle2 className="w-4 h-4 text-[#fed22d] flex-shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
