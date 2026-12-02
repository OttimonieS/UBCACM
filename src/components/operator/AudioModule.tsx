import React, { useState, useEffect } from 'react';
import { Volume2, VolumeX, Play, Music, Disc, Bell } from 'lucide-react';
import { soundEngine } from '@/services/audio';
import { StorageService } from '@/services/storage';

export const AudioModule: React.FC = () => {
  const [bgmVolume, setBgmVolume] = useState(0.65);
  const [sfxVolume, setSfxVolume] = useState(0.85);
  const [isMuted, setIsMuted] = useState(soundEngine.getMuted());
  const [isSaved, setIsSaved] = useState(false);

  useEffect(() => {
    StorageService.getSettings().then((s) => {
      const normalizedSfx = s.sfx_volume > 1 ? s.sfx_volume / 100 : s.sfx_volume;
      const normalizedBgm = s.bgm_volume > 1 ? s.bgm_volume / 100 : s.bgm_volume;
      setBgmVolume(normalizedBgm);
      setSfxVolume(normalizedSfx);
      soundEngine.setVolumes(normalizedBgm, normalizedSfx);
      soundEngine.setMuted(s.sound_enabled === false);
      setIsMuted(s.sound_enabled === false);
    });
  }, []);

  const handleBgmChange = (val: number) => {
    setBgmVolume(val);
    soundEngine.setVolumes(val, sfxVolume);
  };

  const handleSfxChange = (val: number) => {
    setSfxVolume(val);
    soundEngine.setVolumes(bgmVolume, val);
  };

  const handleToggleMute = () => {
    const muted = soundEngine.toggleMute();
    setIsMuted(muted);
    if (!muted) soundEngine.playClick();
  };

  const handleSaveAudioSettings = async () => {
    soundEngine.playClick();
    const current = await StorageService.getSettings();
    await StorageService.updateSettings({
      ...current,
      bgm_volume: bgmVolume,
      sfx_volume: sfxVolume,
      sound_enabled: !isMuted,
    });
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2000);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="p-6 rounded-2xl bg-[#0c101a] border border-[#1e2538] space-y-6">
        <div className="flex items-center justify-between border-b border-[#1e2538] pb-4">
          <div>
            <h3 className="font-serif font-bold text-base text-white flex items-center gap-2">
              <Volume2 className="w-5 h-5 text-[#fed22d]" />
              <span>Cinematic Audio & Arena Sound Configuration</span>
            </h3>
            <p className="text-xs text-neutral-400 mt-0.5">
              Calibrate sound effect volumes and background ambience for stadium speakers and live broadcast feeds.
            </p>
          </div>

          <button
            onClick={handleToggleMute}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border transition-all ${
              isMuted
                ? 'bg-red-950/40 text-red-300 border-red-700/50'
                : 'bg-[#151b2a] text-[#ffd54f] border-[#29344d]'
            }`}
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            <span>{isMuted ? 'Muted' : 'Sound Enabled'}</span>
          </button>
        </div>

        {/* Volume Sliders */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="p-4 rounded-xl bg-[#111522] border border-[#232b40] space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-neutral-200 flex items-center gap-2">
                <Music className="w-4 h-4 text-[#fed22d]" />
                Background Tension Ambience
              </span>
              <span className="font-mono text-[#ffd54f]">{Math.round(bgmVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={bgmVolume}
              onChange={(e) => handleBgmChange(parseFloat(e.target.value))}
              className="w-full accent-[#d4af37]"
            />
          </div>

          <div className="p-4 rounded-xl bg-[#111522] border border-[#232b40] space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-neutral-200 flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#fed22d]" />
                Sound Effects & Fanfare (SFX)
              </span>
              <span className="font-mono text-[#ffd54f]">{Math.round(sfxVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={sfxVolume}
              onChange={(e) => handleSfxChange(parseFloat(e.target.value))}
              className="w-full accent-[#d4af37]"
            />
          </div>
        </div>

        {/* Procedural Sound Test Bench */}
        <div className="space-y-3 pt-2">
          <label className="block text-xs font-mono uppercase text-neutral-400">
            Audio Calibration Test Bench
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <button
              onClick={() => {
                void soundEngine.unlock().then(() => soundEngine.playCountdown(3));
              }}
              className="p-3 rounded-xl bg-[#141a29] border border-[#26314c] text-neutral-200 hover:border-[#d4af37]/60 hover:text-white flex flex-col items-center gap-2"
            >
              <Play className="w-4 h-4 text-[#ffd54f]" />
              <span>Countdown (3-2-1)</span>
            </button>

            <button
              onClick={() => {
                void soundEngine.unlock().then(() => soundEngine.playBoxLanding(false));
              }}
              className="p-3 rounded-xl bg-[#141a29] border border-[#26314c] text-neutral-200 hover:border-[#d4af37]/60 hover:text-white flex flex-col items-center gap-2"
            >
              <Disc className="w-4 h-4 text-[#ffd54f]" />
              <span>Box Landing</span>
            </button>

            <button
              onClick={() => {
                void soundEngine.unlock().then(() => {
                  soundEngine.startBoxExplosionTension(1.6, true);
                  setTimeout(() => soundEngine.stopBoxExplosionTension(), 1650);
                });
              }}
              className="p-3 rounded-xl bg-[#141a29] border border-[#26314c] text-neutral-200 hover:border-[#d4af37]/60 hover:text-white flex flex-col items-center gap-2"
            >
              <Disc className="w-4 h-4 text-[#ffd54f]" />
              <span>Box Charge (Explode)</span>
            </button>

            <button
              onClick={() => {
                void soundEngine.unlock().then(() => soundEngine.playBoxPop(false));
              }}
              className="p-3 rounded-xl bg-[#141a29] border border-[#26314c] text-neutral-200 hover:border-[#d4af37]/60 hover:text-white flex flex-col items-center gap-2"
            >
              <Bell className="w-4 h-4 text-[#ffd54f]" />
              <span>Box Pop Open</span>
            </button>

            <button
              onClick={() => {
                void soundEngine.unlock().then(() => soundEngine.playCardOutWhoosh(true));
              }}
              className="p-3 rounded-xl bg-[#141a29] border border-[#26314c] text-neutral-200 hover:border-[#d4af37]/60 hover:text-white flex flex-col items-center gap-2"
            >
              <Play className="w-4 h-4 text-[#ffd54f]" />
              <span>Card Out Whoosh</span>
            </button>

            <button
              onClick={() => {
                void soundEngine.unlock().then(() => {
                  soundEngine.startSpinDrumRoll(2.0);
                  setTimeout(() => soundEngine.stopSpinDrumRoll(true), 2050);
                });
              }}
              className="p-3 rounded-xl bg-[#141a29] border border-[#26314c] text-neutral-200 hover:border-[#d4af37]/60 hover:text-white flex flex-col items-center gap-2"
            >
              <Disc className="w-4 h-4 text-[#ffd54f]" />
              <span>Spin Drum Roll</span>
            </button>

            <button
              onClick={() => {
                void soundEngine.unlock().then(() => soundEngine.playRevealImpact(false));
              }}
              className="p-3 rounded-xl bg-[#141a29] border border-[#26314c] text-neutral-200 hover:border-[#d4af37]/60 hover:text-white flex flex-col items-center gap-2"
            >
              <Bell className="w-4 h-4 text-[#ffd54f]" />
              <span>Number Reveal</span>
            </button>

            <button
              onClick={() => {
                void soundEngine.unlock().then(() => soundEngine.playCelebrationChime(true));
              }}
              className="p-3 rounded-xl bg-[#141a29] border border-[#26314c] text-neutral-200 hover:border-[#d4af37]/60 hover:text-white flex flex-col items-center gap-2"
            >
              <Music className="w-4 h-4 text-[#ffd54f]" />
              <span>Winner Fanfare</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between pt-4 border-t border-[#1e2538]">
          <span className="text-[11px] text-neutral-400 font-mono">
            Zero-failure offline procedural synthesizer active.
          </span>
          <button
            onClick={handleSaveAudioSettings}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#aa820a] text-black font-semibold text-xs tracking-wide shadow-md hover:brightness-110"
          >
            {isSaved ? 'Settings Saved!' : 'Save Audio Defaults'}
          </button>
        </div>
      </div>
    </div>
  );
};
