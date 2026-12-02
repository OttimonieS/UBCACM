import React, { useState } from 'react';
import { Volume2, VolumeX, Maximize, Trophy, Monitor, Sliders, ShieldCheck } from 'lucide-react';
import { soundEngine } from '@/services/audio';

interface HeaderProps {
  currentView: 'operator' | 'stage';
  onViewChange: (view: 'operator' | 'stage') => void;
  isStageWindowOpen?: boolean;
  onOpenStageWindow?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentView,
  onViewChange,
  isStageWindowOpen = false,
  onOpenStageWindow,
}) => {
  const [isMuted, setIsMuted] = useState(soundEngine.getMuted());

  const handleToggleMute = () => {
    const muted = soundEngine.toggleMute();
    setIsMuted(muted);
    if (!muted) {
      soundEngine.playClick();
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
    <header className="relative z-50 h-16 bg-[#080a0f]/90 backdrop-blur-md border-b border-[#222838] px-6 flex items-center justify-between">
      {/* Brand & Event Title */}
      <div className="flex items-center gap-4">
        <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-gradient-to-br from-[#ffd700] via-[#d4af37] to-[#856404] p-[1px] shadow-[0_0_15px_rgba(212,175,55,0.25)]">
          <div className="w-full h-full bg-[#0c0f17] rounded-[7px] flex items-center justify-center">
            <Trophy className="w-5 h-5 text-[#fed22d]" />
          </div>
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-serif tracking-wider font-bold text-lg text-white">
              GRAND BIB DRAW
            </h1>
            <span className="text-[10px] tracking-widest font-mono uppercase px-2 py-0.5 rounded bg-[#d4af37]/15 text-[#ffd54f] border border-[#d4af37]/30">
              PRO EDITION
            </span>
          </div>
          <p className="text-xs text-neutral-400 font-sans tracking-wide">
            Cinematic Marathon Lucky Draw & Live Show Engine
          </p>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex items-center bg-[#10141f] p-1 rounded-xl border border-[#23293a]">
        <button
          onClick={() => {
            soundEngine.playClick();
            onViewChange('operator');
          }}
          className={`flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-medium tracking-wide transition-all ${
            currentView === 'operator'
              ? 'bg-gradient-to-r from-[#d4af37] to-[#aa820a] text-black font-semibold shadow-md'
              : 'text-neutral-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          Operator Dashboard
        </button>
        <button
          onClick={() => {
            soundEngine.playClick();
            onViewChange('stage');
          }}
          className={`flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-medium tracking-wide transition-all ${
            currentView === 'stage'
              ? 'bg-gradient-to-r from-[#d4af37] to-[#aa820a] text-black font-semibold shadow-md'
              : 'text-neutral-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <Monitor className="w-3.5 h-3.5" />
          Stage Display
        </button>
      </div>

      {/* Status Indicators & Controls */}
      <div className="flex items-center gap-3">
        {/* Dual Window Launcher (when on operator view) */}
        {onOpenStageWindow && (
          <button
            onClick={() => {
              soundEngine.playClick();
              onOpenStageWindow();
            }}
            title="Pop out audience stage display onto secondary projector/monitor"
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
              isStageWindowOpen
                ? 'bg-emerald-950/40 text-emerald-300 border-emerald-600/40'
                : 'bg-[#141926] text-neutral-300 border-[#283046] hover:border-[#d4af37]/50 hover:text-white'
            }`}
          >
            <Monitor className="w-3.5 h-3.5 text-[#ffd54f]" />
            <span>{isStageWindowOpen ? 'Stage Display Active' : 'Launch Stage Screen'}</span>
          </button>
        )}

        {/* Offline & Security Verified Badge */}
        <div className="hidden lg:flex items-center gap-1.5 text-xs text-neutral-400 bg-[#121622] px-3 py-1.5 rounded-lg border border-[#22293b]">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          <span className="font-mono text-[11px] text-neutral-300">CSPRNG / Offline Ready</span>
        </div>

        {/* Audio Mute/Unmute */}
        <button
          onClick={handleToggleMute}
          title={isMuted ? 'Unmute Audio' : 'Mute Audio'}
          className={`p-2 rounded-lg border transition-all ${
            isMuted
              ? 'bg-red-950/30 text-red-400 border-red-700/40 hover:bg-red-900/40'
              : 'bg-[#141926] text-[#ffd54f] border-[#293148] hover:border-[#d4af37]/50 hover:bg-[#1a2133]'
          }`}
        >
          {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        {/* Fullscreen Button */}
        <button
          onClick={handleToggleFullscreen}
          title="Toggle Fullscreen"
          className="p-2 rounded-lg bg-[#141926] text-neutral-300 border border-[#293148] hover:border-[#d4af37]/50 hover:text-white hover:bg-[#1a2133] transition-all"
        >
          <Maximize className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};

