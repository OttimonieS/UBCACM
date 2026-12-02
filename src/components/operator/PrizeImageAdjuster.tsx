import React, { useState, useEffect, useId } from 'react';
import {
  Sliders,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Crop,
  AlertTriangle,
  CheckCircle2,
  Tv,
  CreditCard,
  Palette,
  Sparkles,
  Info,
} from 'lucide-react';
import type { PrizeImageSettings, ImageFitMode, PrizeTier } from '@/types';
import { DEFAULT_PRIZE_IMAGE_SETTINGS } from '@/types';
import { formatPrizeTierLabel } from '@/utils/prizeTierCatalog';
import {
  analyzeImageMetadata,
  detectNonTransparentBoundingBox,
  calculateAutoTrimSettings,
  computePrizeImageStyle,
  IMAGE_BACKGROUND_PRESETS,
  type ImageMetadata,
} from '@/utils/imageAdjustments';

export interface PrizeImageAdjusterProps {
  imageSrc: string;
  prizeName?: string;
  prizeTier?: PrizeTier;
  quantity?: number;
  description?: string;
  settings: PrizeImageSettings;
  onChange: (newSettings: PrizeImageSettings) => void;
  onRemoveImage?: () => void;
}

export const PrizeImageAdjuster: React.FC<PrizeImageAdjusterProps> = ({
  imageSrc,
  prizeName = 'Official Prize',
  prizeTier = 'lucky',
  quantity = 1,
  description = '',
  settings,
  onChange,
  onRemoveImage,
}) => {
  const [metadata, setMetadata] = useState<ImageMetadata | null>(null);
  const [isScanningTrim, setIsScanningTrim] = useState(false);
  const [previewTab, setPreviewTab] = useState<'card' | 'stage'>('card');
  const [projectorResolution, setProjectorResolution] = useState<'1080p' | '1440p' | '4k'>('1080p');
  const customColorInputId = useId();

  // Analyze metadata when imageSrc changes
  useEffect(() => {
    let isCancelled = false;
    if (!imageSrc) {
      queueMicrotask(() => {
        if (!isCancelled) setMetadata(null);
      });
      return;
    }
    analyzeImageMetadata(imageSrc).then((data) => {
      if (!isCancelled) {
        setMetadata(data);
      }
    });
    return () => {
      isCancelled = true;
    };
  }, [imageSrc]);

  const updateSetting = <K extends keyof PrizeImageSettings>(
    key: K,
    value: PrizeImageSettings[K]
  ) => {
    onChange({
      ...settings,
      [key]: value,
    });
  };

  const handleFitChange = (fit: ImageFitMode) => {
    updateSetting('fit', fit);
  };

  const handleReset = () => {
    onChange({ ...DEFAULT_PRIZE_IMAGE_SETTINGS });
  };

  const handleAutoTrim = async () => {
    if (!imageSrc || isScanningTrim) return;
    setIsScanningTrim(true);
    try {
      const trimRect = await detectNonTransparentBoundingBox(imageSrc);
      if (trimRect && metadata && metadata.width > 0 && metadata.height > 0) {
        const autoTrimProps = calculateAutoTrimSettings(
          metadata.width,
          metadata.height,
          trimRect
        );
        onChange({
          ...settings,
          ...autoTrimProps,
          fit: 'custom',
        });
      } else {
        // Fallback gentle zoom if no trim box found
        updateSetting('scale', 125);
      }
    } finally {
      setIsScanningTrim(false);
    }
  };

  const { containerStyle, imageStyle } = computePrizeImageStyle(settings);
  const isGrand = prizeTier === 'grand';

  const resolutionLabels = {
    '1080p': '1920 × 1080 (Full HD)',
    '1440p': '2560 × 1440 (2K QHD)',
    '4k': '3840 × 2160 (4K UHD)',
  };

  return (
    <div className="bg-[#0D243D] border border-[#1B3654] rounded-md overflow-hidden text-[#F5F8FC]">
      {/* Header bar */}
      <div className="px-5 py-3.5 bg-[#091D35] border-b border-[#1B3654] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-lg bg-[#f5b942]/15 text-[#f5b942]">
            <Sliders className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-white tracking-wide">
              Advanced Prize Image Display Management
            </h4>
            <p className="text-[11px] text-neutral-400">
              Zero-distortion scaling & live stage projector preview
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onRemoveImage && (
            <button
              type="button"
              onClick={onRemoveImage}
              className="text-xs px-2.5 py-1.5 rounded-lg text-red-400 hover:bg-red-950/30 border border-red-900/30 transition-colors"
            >
              Remove Image
            </button>
          )}
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-[#091D35] hover:bg-[#132F4C] text-[#9BAFC2] hover:text-[#F5F8FC] border border-[#1B3654] transition-colors"
            title="Reset display adjustments to defaults (Contain, 100%, Center)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>
        </div>
      </div>

      {/* Main split grid: Controls on Left, Dual Preview on Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 divide-y lg:divide-y-0 lg:divide-x divide-[#1B3654]">
        {/* Left Column: Image Controls & Metadata (5 cols) */}
        <div className="lg:col-span-5 p-5 space-y-5">
          {/* Metadata pill badge & resolution alert */}
          {metadata && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span className="px-2 py-0.5 rounded bg-[#091D35] border border-[#1B3654] text-neutral-300">
                  {metadata.width} × {metadata.height} px
                </span>
                <span className="px-2 py-0.5 rounded bg-[#091D35] border border-[#1B3654] text-neutral-300">
                  {metadata.format}
                </span>
                {metadata.fileSizeKb > 0 && (
                  <span className="px-2 py-0.5 rounded bg-[#091D35] border border-[#1B3654] text-neutral-300">
                    {metadata.fileSizeKb} KB
                  </span>
                )}
                {metadata.hasTransparency ? (
                  <span className="px-2 py-0.5 rounded bg-emerald-950/40 border border-emerald-500/30 text-emerald-400 flex items-center gap-1">
                    <Sparkles className="w-3 h-3" /> Transparent PNG
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-neutral-800 border border-neutral-700 text-neutral-400">
                    Opaque Background
                  </span>
                )}
              </div>

              {/* 4K Resolution Banner */}
              {metadata.qualityRating === 'optimal' ? (
                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-emerald-950/20 border border-emerald-500/30 text-emerald-300 text-xs">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                  <div>
                    <span className="font-semibold block">4K Stage Ready</span>
                    <span className="text-[11px] text-emerald-400/80">
                      {metadata.recommendationMessage}
                    </span>
                  </div>
                </div>
              ) : metadata.qualityRating === 'good' ? (
                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-cyan-950/20 border border-cyan-500/30 text-cyan-300 text-xs">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-cyan-400" />
                  <div>
                    <span className="font-semibold block">Full HD Stage Ready</span>
                    <span className="text-[11px] text-cyan-400/80">
                      {metadata.recommendationMessage}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-950/30 border border-amber-500/30 text-amber-200 text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                  <div>
                    <span className="font-semibold block text-amber-300">
                      Resolution Advisory
                    </span>
                    <span className="text-[11px] text-amber-200/80 leading-relaxed block">
                      {metadata.warning || metadata.recommendationMessage}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Section A: Fitting Mode */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-neutral-300 uppercase tracking-wider">
                Fitting Mode
              </label>
              <span className="text-[11px] text-[#f5b942] font-mono">
                {settings.fit === 'contain'
                  ? 'Contain (Default: No Crop)'
                  : settings.fit === 'cover'
                  ? 'Cover (Edge Crop)'
                  : 'Custom Fine-Tune'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => handleFitChange('contain')}
                className={`py-2 px-3 rounded-xl text-xs font-medium border text-center transition-all ${
                  settings.fit === 'contain'
                    ? 'bg-[#005bac]/30 border-[#005bac] text-white shadow-md shadow-[#005bac]/20'
                    : 'bg-[#141b2c] border-[#25324c] text-neutral-400 hover:text-white hover:bg-[#1a233a]'
                }`}
              >
                <div className="font-bold">Contain</div>
                <div className="text-[10px] opacity-75 mt-0.5">Whole Product</div>
              </button>
              <button
                type="button"
                onClick={() => handleFitChange('cover')}
                className={`py-2 px-3 rounded-xl text-xs font-medium border text-center transition-all ${
                  settings.fit === 'cover'
                    ? 'bg-[#005bac]/30 border-[#005bac] text-white shadow-md shadow-[#005bac]/20'
                    : 'bg-[#141b2c] border-[#25324c] text-neutral-400 hover:text-white hover:bg-[#1a233a]'
                }`}
              >
                <div className="font-bold">Cover</div>
                <div className="text-[10px] opacity-75 mt-0.5">Fill Container</div>
              </button>
              <button
                type="button"
                onClick={() => handleFitChange('custom')}
                className={`py-2 px-3 rounded-xl text-xs font-medium border text-center transition-all ${
                  settings.fit === 'custom'
                    ? 'bg-[#005bac]/30 border-[#005bac] text-white shadow-md shadow-[#005bac]/20'
                    : 'bg-[#141b2c] border-[#25324c] text-neutral-400 hover:text-white hover:bg-[#1a233a]'
                }`}
              >
                <div className="font-bold">Custom</div>
                <div className="text-[10px] opacity-75 mt-0.5">Zoom & Pan</div>
              </button>
            </div>
            <p className="text-[11px] text-neutral-400 leading-relaxed">
              {settings.fit === 'contain'
                ? '✓ Recommended for product cutouts: guarantees entire item is visible without cropping any edge.'
                : settings.fit === 'cover'
                ? 'Fills frame completely. Useful for full-bleed promotional photography where edge cropping is acceptable.'
                : 'Fine-tune product size and focal center coordinates using the sliders below.'}
            </p>
          </div>

          {/* Section B: Scale / Zoom Slider */}
          <div className="space-y-2 pt-2 border-t border-[#1e2a42]">
            <div className="flex items-center justify-between text-xs">
              <label className="font-semibold text-neutral-300 flex items-center gap-1.5">
                <ZoomIn className="w-3.5 h-3.5 text-[#25c6c0]" />
                <span>Scale / Zoom</span>
              </label>
              <div className="flex items-center gap-1 font-mono text-[#25c6c0]">
                <span>{settings.scale}%</span>
                <button
                  type="button"
                  onClick={() => updateSetting('scale', 100)}
                  className="ml-1 text-[10px] text-neutral-500 hover:text-neutral-300 underline"
                  title="Reset scale to 100%"
                >
                  (100%)
                </button>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => updateSetting('scale', Math.max(50, settings.scale - 5))}
                className="p-1 rounded bg-[#091D35] hover:bg-[#132F4C] text-[#9BAFC2] hover:text-[#F5F8FC]"
                title="Decrease scale by 5%"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <input
                type="range"
                min="50"
                max="200"
                step="2"
                value={settings.scale}
                onChange={(e) => updateSetting('scale', parseInt(e.target.value) || 100)}
                className="flex-1 accent-[#20B8A0] h-1.5 bg-[#1B3654] rounded-lg cursor-pointer"
              />
              <button
                type="button"
                onClick={() => updateSetting('scale', Math.min(200, settings.scale + 5))}
                className="p-1 rounded bg-[#091D35] hover:bg-[#132F4C] text-[#9BAFC2] hover:text-[#F5F8FC]"
                title="Increase scale by 5%"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Section C & D: Horizontal & Vertical Position */}
          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#1e2a42]">
            {/* Horizontal Position */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-neutral-300">Horiz. Pan</span>
                <span className="font-mono text-[11px] text-[#25c6c0]">
                  {settings.positionX}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                value={settings.positionX}
                onChange={(e) => updateSetting('positionX', parseInt(e.target.value) || 50)}
                className="w-full accent-[#20B8A0] h-1.5 bg-[#1B3654] rounded-lg cursor-pointer"
              />
              <div className="flex items-center justify-between text-[10px] text-neutral-400">
                <button
                  type="button"
                  onClick={() => updateSetting('positionX', 0)}
                  className="hover:text-white"
                >
                  Left (0%)
                </button>
                <button
                  type="button"
                  onClick={() => updateSetting('positionX', 50)}
                  className="hover:text-[#f5b942] font-semibold"
                >
                  Center (50%)
                </button>
                <button
                  type="button"
                  onClick={() => updateSetting('positionX', 100)}
                  className="hover:text-white"
                >
                  Right (100%)
                </button>
              </div>
            </div>

            {/* Vertical Position */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-neutral-300">Vert. Pan</span>
                <span className="font-mono text-[11px] text-[#25c6c0]">
                  {settings.positionY}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                value={settings.positionY}
                onChange={(e) => updateSetting('positionY', parseInt(e.target.value) || 50)}
                className="w-full accent-[#20B8A0] h-1.5 bg-[#1B3654] rounded-lg cursor-pointer"
              />
              <div className="flex items-center justify-between text-[10px] text-neutral-400">
                <button
                  type="button"
                  onClick={() => updateSetting('positionY', 0)}
                  className="hover:text-white"
                >
                  Top (0%)
                </button>
                <button
                  type="button"
                  onClick={() => updateSetting('positionY', 50)}
                  className="hover:text-[#f5b942] font-semibold"
                >
                  Center (50%)
                </button>
                <button
                  type="button"
                  onClick={() => updateSetting('positionY', 100)}
                  className="hover:text-white"
                >
                  Bottom (100%)
                </button>
              </div>
            </div>
          </div>

          {/* Section E: Image Background Options */}
          <div className="space-y-2 pt-2 border-t border-[#1e2a42]">
            <div className="flex items-center justify-between text-xs">
              <label className="font-semibold text-neutral-300 flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-[#f5b942]" />
                <span>Background Matting</span>
              </label>
              <span className="font-mono text-[11px] text-neutral-400">
                {settings.background === 'transparent' ? 'Transparent' : settings.background}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {IMAGE_BACKGROUND_PRESETS.map((preset) => {
                const isSelected = settings.background === preset.value;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => updateSetting('background', preset.value)}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                      isSelected
                        ? 'border-[#f5b942] bg-[#f5b942]/15 text-[#f5b942]'
                        : 'border-[#25324c] bg-[#141b2c] text-neutral-400 hover:text-white'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full border border-neutral-600 shrink-0"
                      style={{
                        backgroundColor:
                          preset.value === 'transparent' ? 'transparent' : preset.value,
                        backgroundImage:
                          preset.value === 'transparent'
                            ? 'linear-gradient(45deg, #444 25%, transparent 25%), linear-gradient(-45deg, #444 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #444 75%), linear-gradient(-45deg, transparent 75%, #444 75%)'
                            : undefined,
                        backgroundSize: '4px 4px',
                      }}
                    />
                    <span>{preset.label}</span>
                  </button>
                );
              })}

              {/* Custom Color Input */}
              <div className="flex items-center gap-1">
                <label
                  htmlFor={customColorInputId}
                  className="text-[11px] text-neutral-400 cursor-pointer hover:text-white"
                >
                  Custom:
                </label>
                <input
                  id={customColorInputId}
                  aria-label="Custom background color picker"
                  type="color"
                  value={settings.background.startsWith('#') ? settings.background : '#07111f'}
                  onChange={(e) => updateSetting('background', e.target.value)}
                  className="w-6 h-6 rounded cursor-pointer border border-[#2b3d60] bg-transparent p-0"
                  title="Pick custom hex background color"
                />
              </div>
            </div>
          </div>

          {/* Section F: Auto-Trim Transparent Margins */}
          <div className="pt-2 border-t border-[#1e2a42]">
            <button
              type="button"
              disabled={isScanningTrim || !imageSrc}
              onClick={handleAutoTrim}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#172744] to-[#122b3b] hover:from-[#1d3257] hover:to-[#173a50] border border-[#2e4d79] text-[#25c6c0] hover:text-white text-xs font-semibold shadow-md transition-all disabled:opacity-50"
            >
              <Crop className="w-4 h-4" />
              <span>
                {isScanningTrim
                  ? 'Analyzing Alpha Bounding Box...'
                  : 'Auto-Trim Transparent Margins'}
              </span>
            </button>
            <p className="text-[10px] text-neutral-400 mt-1.5 leading-relaxed text-center">
              Scans non-transparent pixels on client-side canvas. Centers and scales product comfortably without altering original file bytes.
            </p>
          </div>
        </div>

        {/* Right Column: Realistic Stage Projector Previews (7 cols) */}
        <div className="lg:col-span-7 p-5 flex flex-col justify-between space-y-4 bg-[#071B32]">
          {/* Preview Navigation Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#1c273c]">
            <div className="flex items-center gap-1.5 p-1 rounded-md bg-[#091D35] border border-[#1B3654]">
              <button
                type="button"
                onClick={() => setPreviewTab('card')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  previewTab === 'card'
                    ? 'bg-[#005bac] text-white shadow-sm'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>3:4 Prize Card Preview</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab('stage')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  previewTab === 'stage'
                    ? 'bg-[#005bac] text-white shadow-sm'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                <Tv className="w-3.5 h-3.5" />
                <span>16:9 Projector Stage Preview</span>
              </button>
            </div>

            {/* Resolution Selector for Stage Mode */}
            {previewTab === 'stage' && (
              <div className="flex items-center gap-1 text-[11px] font-mono">
                <span className="text-neutral-500 mr-1">Res:</span>
                {(['1080p', '1440p', '4k'] as const).map((res) => (
                  <button
                    key={res}
                    type="button"
                    onClick={() => setProjectorResolution(res)}
                    className={`px-2 py-0.5 rounded transition-colors ${
                      projectorResolution === res
                        ? 'bg-[#f5b942]/20 border border-[#f5b942] text-[#f5b942]'
                        : 'bg-[#141b2c] text-neutral-400 hover:text-white border border-[#25324c]'
                    }`}
                  >
                    {res.toUpperCase()}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Active Preview Frame */}
          <div className="flex-1 flex items-center justify-center min-h-[360px] p-2 bg-[#050810] rounded-xl border border-[#1b2538] relative overflow-hidden">
            {/* Ambient subtle stage lighting */}
            <div className="absolute inset-0 bg-radial-gradient from-[#005bac]/15 via-transparent to-transparent pointer-events-none" />

            {previewTab === 'card' ? (
              /* --- MODE A: 3:4 PRIZE ORBIT CARD REPLICA --- */
              <div
                className={`w-[260px] sm:w-[280px] aspect-[3/4] rounded-2xl overflow-hidden flex flex-col justify-between p-5 border shadow-2xl relative transition-transform duration-300 ${
                  isGrand
                    ? 'border-[#f5b942] bg-gradient-to-b from-[#122544] via-[#0c1b33] to-[#071223] shadow-[#f5b942]/30 ring-2 ring-[#f5b942]/50'
                    : 'border-[#25c6c0]/40 bg-gradient-to-b from-[#0d223f] via-[#08162b] to-[#050e1c] shadow-[#25c6c0]/15'
                }`}
              >
                {/* 1. Top Card Eyebrow */}
                <div className="flex items-center justify-between">
                  <span
                    className={`font-mono font-bold text-xs tracking-wider uppercase ${
                      isGrand ? 'text-[#f5b942]' : 'text-[#25c6c0]'
                    }`}
                  >
                    {isGrand
                      ? 'GRAND PRIZE'
                      : prizeTier === 'main'
                      ? 'PERFORMANCE PRIZE'
                      : formatPrizeTierLabel(prizeTier).toUpperCase()}
                  </span>
                </div>

                {/* 2. Seamless Floating Cutout Product Visual */}
                <div
                  className="flex-1 min-h-0 flex items-center justify-center relative my-2 overflow-hidden"
                  style={containerStyle}
                >
                  {imageSrc ? (
                    <img
                      src={imageSrc}
                      alt={prizeName}
                      style={imageStyle}
                      className="max-w-[90%] max-h-[90%] drop-shadow-[0_14px_22px_rgba(0,0,0,0.55)]"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-neutral-500 font-mono text-xs">
                      No Image Set
                    </div>
                  )}
                </div>

                {/* 3. Bottom Block: Title, Winner Count, and Distribution Subtext */}
                <div className="flex flex-col gap-1 z-10">
                  <h5 className="font-serif font-extrabold text-white text-lg tracking-wide uppercase line-clamp-2 leading-tight">
                    {prizeName}
                  </h5>

                  <div
                    className={`font-mono font-bold text-xs uppercase tracking-wide ${
                      isGrand ? 'text-[#f5b942]' : 'text-[#25c6c0]'
                    }`}
                  >
                    {String(Math.max(1, quantity)).padStart(2, '0')}{' '}
                    {quantity === 1 ? 'WINNER' : 'WINNERS'}
                  </div>

                  {description && (
                    <p className="text-[11px] text-[#7e9bb6] line-clamp-1 leading-snug">
                      {description}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              /* --- MODE B: 16:9 PROJECTOR STAGE SIMULATION --- */
              <div className="w-full max-w-[460px] aspect-[16/9] bg-[#02050b] border border-[#1f2d48] rounded-xl overflow-hidden shadow-2xl relative flex flex-col items-center justify-center">
                {/* Stage simulated spotlight beams */}
                <div className="absolute top-0 inset-x-0 h-32 bg-gradient-to-b from-[#ffd700]/15 via-transparent to-transparent pointer-events-none" />
                <div className="absolute bottom-0 inset-x-0 h-12 bg-gradient-to-t from-[#005bac]/30 to-transparent pointer-events-none" />

                {/* Event stage simulated header branding */}
                <div className="absolute top-2.5 inset-x-4 flex items-center justify-between text-[9px] font-mono text-neutral-400 opacity-70 pointer-events-none">
                  <span>BCA × CITRALAND MARATHON</span>
                  <span className="text-[#f5b942] font-semibold">
                    {resolutionLabels[projectorResolution]}
                  </span>
                </div>

                {/* Center Stage Presentation Pedestal */}
                <div className="relative z-10 flex flex-col items-center">
                  <div
                    className="w-32 sm:w-40 aspect-square rounded-2xl overflow-hidden border shadow-2xl relative"
                    style={{
                      borderColor: isGrand ? 'rgba(245, 185, 66, 0.5)' : 'rgba(37, 198, 192, 0.4)',
                      boxShadow: isGrand
                        ? '0 10px 30px rgba(245, 185, 66, 0.25)'
                        : '0 10px 30px rgba(37, 198, 192, 0.2)',
                      ...containerStyle,
                    }}
                  >
                    {imageSrc ? (
                      <img
                        src={imageSrc}
                        alt={prizeName}
                        style={imageStyle}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-neutral-500 font-mono text-[10px]">
                        No Image
                      </div>
                    )}
                  </div>

                  {/* Stage title reflection */}
                  <div className="mt-2 text-center">
                    <span className="text-[9px] font-mono uppercase tracking-[0.2em] text-[#25c6c0] block">
                      {isGrand ? 'GRAND PRIZE MOMENT' : 'OFFICIAL AWARD'}
                    </span>
                    <h6 className="text-xs font-serif font-bold text-white tracking-wide">
                      {prizeName}
                    </h6>
                  </div>
                </div>

                {/* Ground reflection plate */}
                <div className="absolute bottom-2 w-3/4 h-2 bg-gradient-to-r from-transparent via-[#ffd700]/20 to-transparent rounded-full blur-sm pointer-events-none" />
              </div>
            )}
          </div>

          {/* Footer Preview Info */}
          <div className="flex items-center justify-between text-[11px] text-neutral-400 pt-1 border-t border-[#1a253a]">
            <div className="flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-[#25c6c0]" />
              <span>
                {previewTab === 'card'
                  ? 'Real-time 3:4 portrait card ratio matching the 3D orbit carousel on stage.'
                  : `Simulating ${resolutionLabels[projectorResolution]} stage canvas aspect ratio.`}
              </span>
            </div>
            <span className="font-mono text-emerald-400 font-semibold">
              Live Synchronized
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
