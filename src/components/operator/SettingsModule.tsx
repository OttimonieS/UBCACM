import React, { useState, useEffect } from 'react';
import { Settings, Shield, Palette, Clock } from 'lucide-react';
import type { DrawSettings } from '@/types';
import { StorageService } from '@/services/storage';
import { soundEngine } from '@/services/audio';

export const SettingsModule: React.FC = () => {
  const [settings, setSettings] = useState<DrawSettings | null>(null);
  const [isSaved, setIsSaved] = useState(false);

  useEffect(() => {
    StorageService.getSettings().then(setSettings);
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    soundEngine.playClick();
    await StorageService.updateSettings(settings);
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2000);
  };

  if (!settings) return null;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <form onSubmit={handleSave} className="p-6 rounded-2xl bg-[#0c101a] border border-[#1e2538] space-y-6 text-xs">
        <div className="flex items-center justify-between border-b border-[#1e2538] pb-4">
          <div>
            <h3 className="font-serif font-bold text-base text-white flex items-center gap-2">
              <Settings className="w-5 h-5 text-[#fed22d]" />
              <span>Event Branding & Fairness Rules</span>
            </h3>
            <p className="text-xs text-neutral-400 mt-0.5">
              Customize tournament branding, countdown intervals, and cryptographic draw constraints.
            </p>
          </div>

          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#aa820a] text-black font-semibold text-xs tracking-wide shadow-md hover:brightness-110"
          >
            {isSaved ? 'Settings Saved!' : 'Save Changes'}
          </button>
        </div>

        {/* Event Branding */}
        <div className="space-y-4">
          <h4 className="font-mono text-xs text-[#ffd54f] uppercase tracking-wider flex items-center gap-2">
            <Palette className="w-4 h-4" />
            <span>Event Identity & Typography</span>
          </h4>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-neutral-400 font-mono mb-1">Event Main Title</label>
              <input
                type="text"
                required
                value={settings.event_name}
                onChange={(e) => setSettings({ ...settings, event_name: e.target.value })}
                className="w-full bg-[#131826] border border-[#27324c] rounded-xl px-3.5 py-2.5 text-white font-serif font-bold focus:outline-none focus:border-[#d4af37]"
              />
            </div>

            <div>
              <label className="block text-neutral-400 font-mono mb-1">Event Subtitle / Gala Header</label>
              <input
                type="text"
                required
                value={settings.event_subtitle}
                onChange={(e) => setSettings({ ...settings, event_subtitle: e.target.value })}
                className="w-full bg-[#131826] border border-[#27324c] rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-[#d4af37]"
              />
            </div>
          </div>
        </div>

        {/* Draw Timing & Physics */}
        <div className="space-y-4 pt-4 border-t border-[#1e2538]">
          <h4 className="font-mono text-xs text-[#ffd54f] uppercase tracking-wider flex items-center gap-2">
            <Clock className="w-4 h-4" />
            <span>Show Timing & Pacing</span>
          </h4>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-[#111522] border border-[#232b40] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-neutral-200">Countdown Duration</span>
                <span className="font-mono text-[#ffd54f] font-bold">{settings.countdown_seconds}s</span>
              </div>
              <input
                type="range"
                min="1"
                max="10"
                value={settings.countdown_seconds}
                onChange={(e) =>
                  setSettings({ ...settings, countdown_seconds: parseInt(e.target.value) || 3 })
                }
                className="w-full accent-[#d4af37]"
              />
              <p className="text-[10px] text-neutral-500 font-mono">
                Duration of 3... 2... 1... audience countdown.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#111522] border border-[#232b40] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-neutral-200">Animation Acceleration Duration</span>
                <span className="font-mono text-[#ffd54f] font-bold">
                  {settings.animation_duration_seconds}s
                </span>
              </div>
              <input
                type="range"
                min="3"
                max="15"
                step="0.5"
                value={settings.animation_duration_seconds}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    animation_duration_seconds: parseFloat(e.target.value) || 6,
                  })
                }
                className="w-full accent-[#d4af37]"
              />
              <p className="text-[10px] text-neutral-500 font-mono">
                Time numbers roll along digital track before grand reveal.
              </p>
            </div>
          </div>
        </div>

        {/* Fairness Rules */}
        <div className="space-y-4 pt-4 border-t border-[#1e2538]">
          <h4 className="font-mono text-xs text-[#ffd54f] uppercase tracking-wider flex items-center gap-2">
            <Shield className="w-4 h-4" />
            <span>Fairness & Eligibility Constraints</span>
          </h4>

          <div className="p-4 rounded-xl bg-[#111522] border border-[#232b40] flex items-center justify-between">
            <div className="space-y-1">
              <span className="font-bold text-white text-xs block">Allow Multiple Prize Wins</span>
              <p className="text-neutral-400 text-[11px] leading-relaxed max-w-xl">
                When disabled (default), participants who have already won a confirmed prize are automatically excluded from subsequent prize draws.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={settings.allow_multiple_wins}
                onChange={(e) => setSettings({ ...settings, allow_multiple_wins: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-[#21293c] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#d4af37]"></div>
            </label>
          </div>
        </div>
      </form>
    </div>
  );
};
