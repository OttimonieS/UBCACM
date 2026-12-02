import React, { useState, useEffect, useRef } from 'react';
import {
  Plus,
  Edit2,
  Trash2,
  Trophy,
  ArrowUp,
  ArrowDown,
  Upload,
} from 'lucide-react';
import type { Prize, PrizeTier, PrizeImageSettings } from '@/types';
import { DEFAULT_PRIZE_IMAGE_SETTINGS } from '@/types';
import { StorageService, type PrizeInput } from '@/services/storage';
import { getPrizeTierConfig } from '@/constants/theme';
import { usePrizeTiers } from '@/utils/prizeTierCatalog';
import { soundEngine } from '@/services/audio';
import { stageSync } from '@/services/stageSync';
import { PrizeVisual } from '@/components/common/PrizeVisual';
import { PrizeImageAdjuster } from '@/components/operator/PrizeImageAdjuster';

export const PrizesModule: React.FC = () => {
  const { activeTiers, tiers: allTiers } = usePrizeTiers();
  const [prizes, setPrizes] = useState<Prize[]>([]);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPrize, setEditingPrize] = useState<Prize | null>(null);
  const [formName, setFormName] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formTier, setFormTier] = useState<PrizeTier>('lucky');
  const [formQty, setFormQty] = useState(1);
  const [formImage, setFormImage] = useState('');
  const [formImageSettings, setFormImageSettings] = useState<PrizeImageSettings>({
    ...DEFAULT_PRIZE_IMAGE_SETTINGS,
  });
  const [formAnimation, setFormAnimation] = useState('spotlight-burst');
  const [formError, setFormError] = useState('');
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const loadPrizes = async () => {
    try {
      const list = await StorageService.getPrizes();
      setPrizes(list);
    } catch (err) {
      console.error('Failed to load prizes:', err);
    }
  };

  useEffect(() => {
    loadPrizes();
  }, []);

  const openAddModal = () => {
    soundEngine.playClick();
    setEditingPrize(null);
    setFormName('');
    setFormDesc('');
    setFormTier('lucky');
    setFormQty(1);
    setFormImage('');
    setFormImageSettings({ ...DEFAULT_PRIZE_IMAGE_SETTINGS });
    setFormAnimation('spotlight-burst');
    setFormError('');
    setIsModalOpen(true);
  };

  const openEditModal = (p: Prize) => {
    soundEngine.playClick();
    setEditingPrize(p);
    setFormName(p.name);
    setFormDesc(p.description);
    setFormTier(p.prize_tier);
    setFormQty(p.quantity);
    setFormImage(p.image_path || '');
    setFormImageSettings(
      p.image_settings ? { ...p.image_settings } : { ...DEFAULT_PRIZE_IMAGE_SETTINGS }
    );
    setFormAnimation(p.animation_style || 'spotlight-burst');
    setFormError('');
    setIsModalOpen(true);
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFormImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSavePrize = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!formName.trim()) {
      setFormError('Prize name is required');
      return;
    }
    if (formQty < 1) {
      setFormError('Quantity must be at least 1');
      return;
    }

    try {
      const input: PrizeInput = {
        name: formName.trim(),
        description: formDesc.trim(),
        prize_tier: formTier,
        quantity: formQty,
        image_path: formImage.trim() || undefined,
        image_settings: formImage.trim() ? formImageSettings : undefined,
        animation_style: formAnimation,
      };

      if (editingPrize) {
        await StorageService.updatePrize(editingPrize.id, input);
      } else {
        await StorageService.insertPrize(input);
      }

      soundEngine.playCelebrationChime();
      setIsModalOpen(false);
      const updated = await StorageService.getPrizes();
      setPrizes(updated);
      await stageSync.publishPrizesUpdated(updated, editingPrize ? 'update' : 'insert');
    } catch (err: unknown) {
      setFormError((err as Error).message || 'Failed to save prize');
    }
  };

  const handleDeletePrize = async (id: string) => {
    if (!confirm('Are you sure you want to delete this prize? Any associated draw records will remain in audit logs.'))
      return;
    soundEngine.playClick();
    try {
      await StorageService.deletePrizeWithOutcome(id);
      const updated = await StorageService.getPrizes();
      setPrizes(updated);
      await stageSync.publishPrizesUpdated(updated, 'delete');
    } catch (err) {
      console.error('Failed to delete prize:', err);
    }
  };

  // Reorder Prize sequence (move up / down)
  const handleMoveOrder = async (index: number, direction: 'up' | 'down') => {
    soundEngine.playClick();
    const newIdx = direction === 'up' ? index - 1 : index + 1;
    if (newIdx < 0 || newIdx >= prizes.length) return;

    const list = [...prizes];
    const temp = list[index];
    list[index] = list[newIdx];
    list[newIdx] = temp;

    const updated = await StorageService.reorderPrizes(list.map((p) => p.id));
    setPrizes(updated);
    await stageSync.publishPrizesUpdated(updated, 'reorder');
  };

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-[#0a0d14] border border-[#1e2538]">
        <div>
          <h3 className="font-serif font-bold text-base text-white tracking-wide flex items-center gap-2">
            <Trophy className="w-4 h-4 text-[#fed22d]" />
            <span>Prize Tier Architecture & Show Schedule</span>
          </h3>
          <p className="text-xs text-neutral-400 mt-0.5">
            Organize prize tiers and sequence for the live ceremony. The Grand Prize will receive the maximum cinematic presentation.
          </p>
        </div>

        <button
          onClick={openAddModal}
          className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#aa820a] text-black font-semibold text-xs tracking-wide shadow-md hover:brightness-110 active:scale-[0.98] transition-all"
        >
          <Plus className="w-3.5 h-3.5 text-black" />
          <span>Create Prize</span>
        </button>
      </div>

      {/* Prize Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {prizes.map((prize, idx) => {
          const tierConfig = getPrizeTierConfig(prize.prize_tier);
          return (
            <div
              key={prize.id}
              className={`p-5 rounded-2xl bg-[#0c101a] border ${tierConfig.borderClass} ${tierConfig.glowClass} flex flex-col justify-between relative overflow-hidden transition-all hover:scale-[1.01]`}
            >
              {/* Background Glow */}
              <div
                className="absolute top-0 right-0 w-32 h-32 rounded-full blur-3xl pointer-events-none opacity-20"
                style={{ backgroundColor: tierConfig.accentColor }}
              />

              <div className="space-y-3 relative z-10">
                {/* Header Badge & Order */}
                <div className="flex items-center justify-between">
                  <span
                    className={`text-[9px] font-mono tracking-widest uppercase px-2.5 py-0.5 rounded-full border ${tierConfig.badgeClass}`}
                  >
                    {tierConfig.label}
                  </span>
                  <div className="flex items-center gap-1 text-neutral-400">
                    <button
                      disabled={idx === 0}
                      onClick={() => handleMoveOrder(idx, 'up')}
                      title="Move earlier in ceremony"
                      className="p-1 rounded hover:text-white disabled:opacity-20"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      disabled={idx === prizes.length - 1}
                      onClick={() => handleMoveOrder(idx, 'down')}
                      title="Move later in ceremony"
                      className="p-1 rounded hover:text-white disabled:opacity-20"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Prize Image Visual Preview */}
                <PrizeVisual
                  prize={prize}
                  className="w-full h-32 rounded-xl mb-1"
                />

                {/* Prize Title & Description */}
                <div>
                  <h4 className="font-serif font-bold text-base text-white line-clamp-1">
                    {prize.name}
                  </h4>
                  <p className="text-xs text-neutral-400 line-clamp-2 mt-1 leading-relaxed">
                    {prize.description || 'No description provided.'}
                  </p>
                </div>

                {/* Stock Stats */}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#1e2538] text-xs">
                  <div>
                    <span className="text-[10px] text-neutral-500 block uppercase font-mono">
                      Allocated
                    </span>
                    <span className="font-mono font-bold text-white text-base">
                      {prize.quantity} Units
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-neutral-500 block uppercase font-mono">
                      Remaining
                    </span>
                    <span
                      className={`font-mono font-bold text-base ${
                        prize.remaining_quantity > 0 ? 'text-emerald-400' : 'text-neutral-500'
                      }`}
                    >
                      {prize.remaining_quantity} Left
                    </span>
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex items-center justify-between pt-4 mt-3 border-t border-[#1a2030] relative z-10">
                <span className="text-[10px] font-mono text-neutral-500">
                  Draw Order: #{idx + 1}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => openEditModal(prize)}
                    className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/5"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleDeletePrize(prize.id)}
                    className="p-1.5 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-red-950/30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add / Edit Prize Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl bg-[#0f131f] border border-[#2a344d] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#222a3d] p-5 shrink-0">
              <h3 className="font-serif font-bold text-base text-white">
                {editingPrize ? 'Edit Prize Configuration' : 'Create New Prize'}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-neutral-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            {formError && (
              <div className="mx-6 mt-4 p-3 rounded-xl bg-red-950/40 border border-red-700/50 text-xs text-red-300 shrink-0">
                {formError}
              </div>
            )}

            <form onSubmit={handleSavePrize} className="p-6 space-y-4 text-xs overflow-y-auto flex-1">
              <div>
                <label className="block text-neutral-400 font-mono mb-1">Prize Name</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. World Major Marathon Tour & Trophy"
                  className="w-full bg-[#151a2a] border border-[#2b354d] rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-[#d4af37]"
                />
              </div>

              <div>
                <label className="block text-neutral-400 font-mono mb-1">Description</label>
                <textarea
                  rows={2}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  placeholder="e.g. VIP all-inclusive flights, race registration, and championship trophy"
                  className="w-full bg-[#151a2a] border border-[#2b354d] rounded-xl px-3.5 py-2 text-white focus:outline-none focus:border-[#d4af37]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-neutral-400 font-mono mb-1">Prize Tier</label>
                  <select
                    value={formTier}
                    onChange={(e) => setFormTier(e.target.value as PrizeTier)}
                    className="w-full bg-[#151a2a] border border-[#2b354d] rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-[#d4af37]"
                  >
                    {(activeTiers.length > 0 ? activeTiers : allTiers)
                      .concat(
                        editingPrize &&
                          !activeTiers.some((t) => t.code === editingPrize.prize_tier)
                          ? allTiers.filter((t) => t.code === editingPrize.prize_tier)
                          : []
                      )
                      .map((t) => (
                        <option key={t.id} value={t.code}>
                          {t.label}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-neutral-400 font-mono mb-1">Quantity (Units)</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={formQty}
                    onChange={(e) => setFormQty(parseInt(e.target.value) || 1)}
                    className="w-full bg-[#151a2a] border border-[#2b354d] rounded-xl px-3.5 py-2.5 text-white font-mono focus:outline-none focus:border-[#d4af37]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-neutral-400 font-mono mb-1">Animation Reveal Profile</label>
                  <select
                    value={formAnimation}
                    onChange={(e) => setFormAnimation(e.target.value)}
                    className="w-full bg-[#151a2a] border border-[#2b354d] rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-[#d4af37]"
                  >
                    <option value="spotlight-burst">Olympic Spotlight & Golden Particle Burst</option>
                    <option value="stadium-lasers">High-Speed Stadium Light Streaks</option>
                    <option value="grand-pinnacle">Grand Pinnacle Slow-Motion Zoom & Confetti</option>
                  </select>
                </div>

                <div>
                  <label className="block text-neutral-400 font-mono mb-1">
                    High-Resolution Product Image
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      className="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#141b2c] hover:bg-[#1c263c] border border-[#2b354d] text-white transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{formImage ? 'Replace Image' : 'Upload Image'}</span>
                    </button>
                    {formImage && (
                      <button
                        type="button"
                        onClick={() => setFormImage('')}
                        className="px-3 py-2.5 rounded-xl bg-[#141b2c] hover:bg-red-950/40 border border-[#2b354d] text-neutral-400 hover:text-red-400 transition-colors"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Advanced Image Display Management Controls & Real-Time Preview */}
              {formImage && (
                <div className="pt-2">
                  <PrizeImageAdjuster
                    imageSrc={formImage}
                    prizeName={formName || 'Preview Prize'}
                    prizeTier={formTier}
                    quantity={formQty}
                    description={formDesc}
                    settings={formImageSettings}
                    onChange={setFormImageSettings}
                    onRemoveImage={() => setFormImage('')}
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#222a3d]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[#141926] text-neutral-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#aa820a] text-black font-semibold shadow-md hover:brightness-110"
                >
                  {editingPrize ? 'Save Changes' : 'Create Prize'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
