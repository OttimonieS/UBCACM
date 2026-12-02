import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Eye,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import type {
  CanonicalStageScene,
  DrawAnimationPresetId,
  DrawAnimationSettings,
  Prize,
  WinningCandidate,
} from '@/types';
import { sanitizeAnimationSettings } from '@/constants/animationSettings';
import {
  DRAW_ANIMATION_PRESETS,
  getDrawAnimationPresetMeta,
  renderPresetMiniPreviewFrame,
  type DrawAnimationPresetMetadata,
} from '@/utils/presetAnimations';
import { BcaStageDisplay } from '@/components/stage/bca/BcaStageDisplay';
import { Button } from '@/components/common/Button';
import { Badge } from '@/components/ui';

export interface DrawAnimationStyleSectionProps {
  animationSettings: DrawAnimationSettings;
  selectedPrize: Prize | null;
  sampleBibs: string[];
  isDrawRunning: boolean;
  onSelectPreset: (presetId: DrawAnimationPresetId) => Promise<void> | void;
}

const MOCK_PREVIEW_PRIZE: Prize = {
  id: 'mock-preview-prize',
  name: 'OFFICIAL MARATHON CHAMPIONSHIP WATCH',
  description: 'Isolated Animation Preview — Does Not Affect Live Draw',
  quantity: 1,
  remaining_quantity: 1,
  prize_tier: 'main',
  display_order: 1,
  status: 'active',
  created_at: '2026-11-18T00:00:00Z',
};

const MOCK_PREVIEW_WINNER: WinningCandidate = {
  drawId: 'mock-preview-draw-001',
  bibNumber: '202688',
  participantName: 'PREVIEW RUNNER (SIMULATION)',
  category: '42K FULL MARATHON',
  prizeName: 'OFFICIAL MARATHON CHAMPIONSHIP WATCH',
  prizeTier: 'main',
  drawStatus: 'confirmed',
};

const MOCK_SAMPLE_BIBS: string[] = Array.from({ length: 96 }, (_, idx) =>
  String(100101 + idx * 73).padStart(6, '0')
);

const PREVIEW_PHASE_STEPS = [
  { id: 'PREPARATION', label: '1. Preparation', scene: 'READY' as CanonicalStageScene },
  { id: 'IGNITION', label: '2. Ignition & Build-up', scene: 'BOX_ANIMATION' as CanonicalStageScene },
  { id: 'SUSPENSE', label: '3. Suspense & Convergence', scene: 'BOX_ANIMATION' as CanonicalStageScene },
  { id: 'BOX_OPEN', label: '4. Box Opening', scene: 'BOX_REVEAL' as CanonicalStageScene },
  { id: 'ROLLING', label: '5. Digit Odometer', scene: 'NUMBER_SELECTION' as CanonicalStageScene },
  { id: 'REVEAL', label: '6. Winner Reveal', scene: 'WINNER_REVEAL' as CanonicalStageScene },
] as const;

export const DrawAnimationStyleSection: React.FC<DrawAnimationStyleSectionProps> = ({
  animationSettings,
  selectedPrize,
  sampleBibs,
  isDrawRunning,
  onSelectPreset,
}) => {
  const activePresetId: DrawAnimationPresetId =
    animationSettings.animationPreset ?? 'floating-bib-cards';
  const activePresetMeta = useMemo(
    () => getDrawAnimationPresetMeta(activePresetId),
    [activePresetId]
  );

  // Miniature card canvas refs for single-loop 60 FPS thumbnail previews
  const miniCanvasRefs = useRef<Record<string, HTMLCanvasElement | null>>({});

  // Isolated Preview Modal state (never mutates stageSync or backend DB)
  const [previewPresetId, setPreviewPresetId] = useState<DrawAnimationPresetId | null>(null);
  const [previewScene, setPreviewScene] = useState<CanonicalStageScene>('BOX_ANIMATION');
  const [previewPhaseIdx, setPreviewPhaseIdx] = useState<number>(1);
  const [previewNonce, setPreviewNonce] = useState<number>(1);
  const [isPreviewPaused, setIsPreviewPaused] = useState<boolean>(false);
  const [isPreviewStopped, setIsPreviewStopped] = useState<boolean>(false);
  const [previewScale, setPreviewScale] = useState<number>(0.42);
  const [applyingId, setApplyingId] = useState<DrawAnimationPresetId | null>(null);

  const previewViewportRef = useRef<HTMLDivElement | null>(null);
  const previewTimersRef = useRef<number[]>([]);

  const clearPreviewTimers = useCallback(() => {
    for (const tid of previewTimersRef.current) {
      window.clearTimeout(tid);
    }
    previewTimersRef.current = [];
  }, []);

  // Single shared rAF loop for the 8 miniature preset card canvases (paused while modal is open)
  useEffect(() => {
    if (previewPresetId !== null) return;
    const loop = { rafId: 0 };
    const startMs = performance.now();

    const renderThumbnails = (now: number) => {
      const elapsedSec = Math.max(0, (now - startMs) / 1000);
      for (const preset of DRAW_ANIMATION_PRESETS) {
        const cv = miniCanvasRefs.current[preset.id];
        if (!cv) continue;
        const ctx = cv.getContext('2d');
        if (!ctx) continue;
        renderPresetMiniPreviewFrame(ctx, cv.width, cv.height, preset.id, elapsedSec);
      }
      loop.rafId = window.requestAnimationFrame(renderThumbnails);
    };

    loop.rafId = window.requestAnimationFrame(renderThumbnails);
    return () => {
      if (loop.rafId) window.cancelAnimationFrame(loop.rafId);
    };
  }, [previewPresetId]);

  // Responsive scale observer for the 16:9 isolated preview stage modal
  useEffect(() => {
    if (!previewPresetId) return;
    const el = previewViewportRef.current;
    if (!el) return;
    const updateScale = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setPreviewScale(Math.max(0.2, Math.min(rect.width / 1920, rect.height / 1080)));
      }
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, [previewPresetId]);

  // Isolated preview settings using snappier preview timings so the full show can be evaluated comfortably
  const isolatedPreviewSettings = useMemo<DrawAnimationSettings>(() => {
    const targetPreset = previewPresetId ?? activePresetId;
    const isCardExplosionStory = targetPreset === 'bib-card-explosion';
    const base = sanitizeAnimationSettings({
      ...animationSettings,
      animationPreset: targetPreset,
      orbitDuration: isCardExplosionStory
        ? 8.0
        : Math.min(6, Math.max(4, animationSettings.orbitDuration || 5)),
      convergenceDuration: isCardExplosionStory
        ? 2.2
        : Math.min(2, Math.max(1.2, animationSettings.convergenceDuration || 1.6)),
      boxShakeDuration: isCardExplosionStory ? 2.0 : 1.4,
      boxOpeningDuration: isCardExplosionStory ? 0.85 : 1.1,
      digitSpinDuration: 0.45,
      digitLockDuration: 0.2,
      winnerCardEntranceDuration: 0.75,
    });
    return base;
  }, [animationSettings, previewPresetId, activePresetId]);

  const schedulePreviewSequence = useCallback(
    (presetToPlay: DrawAnimationPresetId) => {
      clearPreviewTimers();
      const nonce = Date.now();
      setPreviewPresetId(presetToPlay);
      setPreviewNonce(nonce);
      setIsPreviewPaused(false);
      setIsPreviewStopped(false);

      // Start at Phase 1 (brief Preparation) -> Phase 2/3 (BOX_ANIMATION: Ignition, Build-up, Suspense, Convergence, Shake)
      setPreviewPhaseIdx(0);
      setPreviewScene('READY');

      const isCardExplosionStory = presetToPlay === 'bib-card-explosion';
      const orbitMs = Math.round(
        (isCardExplosionStory
          ? 8.0
          : Math.min(6, Math.max(4, animationSettings.orbitDuration || 5))) * 1000
      );
      const convMs = Math.round(
        (isCardExplosionStory
          ? 2.2
          : Math.min(2, Math.max(1.2, animationSettings.convergenceDuration || 1.6))) * 1000
      );
      const shakeMs = Math.round((isCardExplosionStory ? 2.0 : 1.4) * 1000);
      const openMs = Math.round((isCardExplosionStory ? 0.85 : 1.1) * 1000);
      const boxTotalMs = orbitMs + convMs + shakeMs;
      const rollingMs = 3100;

      const t1 = window.setTimeout(() => {
        setPreviewPhaseIdx(1);
        setPreviewScene('BOX_ANIMATION');
      }, 450);

      const t2 = window.setTimeout(() => {
        setPreviewPhaseIdx(2);
      }, 450 + Math.round(orbitMs * 0.62));

      const t3 = window.setTimeout(() => {
        setPreviewPhaseIdx(3);
        setPreviewScene('BOX_REVEAL');
      }, 450 + boxTotalMs);

      const t4 = window.setTimeout(() => {
        setPreviewPhaseIdx(4);
        setPreviewScene('NUMBER_SELECTION');
      }, 450 + boxTotalMs + openMs);

      const t5 = window.setTimeout(() => {
        setPreviewPhaseIdx(5);
        setPreviewScene('WINNER_REVEAL');
      }, 450 + boxTotalMs + openMs + rollingMs);

      const t6 = window.setTimeout(() => {
        setPreviewScene('WINNER_CONFIRMED');
      }, 450 + boxTotalMs + openMs + rollingMs + 1800);

      previewTimersRef.current = [t1, t2, t3, t4, t5, t6];
    },
    [animationSettings.convergenceDuration, animationSettings.orbitDuration, clearPreviewTimers]
  );

  const handleOpenPreview = useCallback(
    (presetId: DrawAnimationPresetId) => {
      schedulePreviewSequence(presetId);
    },
    [schedulePreviewSequence]
  );

  const handleReplayPreview = useCallback(() => {
    if (!previewPresetId) return;
    schedulePreviewSequence(previewPresetId);
  }, [previewPresetId, schedulePreviewSequence]);

  const handleStopPreview = useCallback(() => {
    clearPreviewTimers();
    setIsPreviewStopped(true);
    setIsPreviewPaused(false);
    setPreviewPhaseIdx(0);
    setPreviewScene('READY');
  }, [clearPreviewTimers]);

  const handleClosePreviewModal = useCallback(() => {
    clearPreviewTimers();
    setPreviewPresetId(null);
    setIsPreviewPaused(false);
    setIsPreviewStopped(false);
  }, [clearPreviewTimers]);

  useEffect(() => {
    return () => {
      clearPreviewTimers();
    };
  }, [clearPreviewTimers]);

  const handleApplyPreset = useCallback(
    async (presetId: DrawAnimationPresetId) => {
      setApplyingId(presetId);
      try {
        await onSelectPreset(presetId);
      } finally {
        setApplyingId(null);
      }
    },
    [onSelectPreset]
  );

  const previewMeta: DrawAnimationPresetMetadata | null = useMemo(
    () => (previewPresetId ? getDrawAnimationPresetMeta(previewPresetId) : null),
    [previewPresetId]
  );

  const effectivePreviewPrize = useMemo<Prize>(() => {
    if (!selectedPrize) return MOCK_PREVIEW_PRIZE;
    return {
      ...selectedPrize,
      id: `preview-${selectedPrize.id}`,
    };
  }, [selectedPrize]);

  const effectivePreviewWinner = useMemo<WinningCandidate>(
    () => ({
      ...MOCK_PREVIEW_WINNER,
      prizeName: effectivePreviewPrize.name,
      prizeTier: effectivePreviewPrize.prize_tier || 'main',
    }),
    [effectivePreviewPrize]
  );

  const effectivePreviewBibs = useMemo(
    () => (sampleBibs.length >= 24 ? sampleBibs : MOCK_SAMPLE_BIBS),
    [sampleBibs]
  );

  return (
    <section
      data-testid="control-room-animation-style-section"
      style={{
        background: 'linear-gradient(165deg, rgba(4, 15, 33, 0.96), rgba(6, 22, 46, 0.96))',
        border: '1px solid rgba(56, 189, 248, 0.24)',
        borderRadius: '16px',
        padding: '18px 20px',
        boxShadow: '0 14px 34px rgba(2, 8, 23, 0.5)',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
      }}
    >
      {/* Section Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          borderBottom: '1px solid rgba(148, 163, 184, 0.14)',
          paddingBottom: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              background: 'linear-gradient(135deg, rgba(0, 91, 172, 0.45), rgba(32, 184, 160, 0.28))',
              border: '1px solid rgba(56, 189, 248, 0.45)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#38bdf8',
            }}
          >
            <Wand2 size={18} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h2
                style={{
                  margin: 0,
                  fontSize: '1.04rem',
                  fontWeight: 800,
                  color: '#f8fafc',
                  letterSpacing: '0.01em',
                }}
              >
                Draw Animation Style
              </h2>
              <Badge tone="teal" data-testid="active-animation-preset-badge">
                Active: Preset {activePresetMeta.code} — {activePresetMeta.name}
              </Badge>
            </div>
            <p style={{ margin: '2px 0 0', fontSize: '0.77rem', color: '#94a3b8' }}>
              Select and preview any stadium animation preset before Open Box. Previews run in an
              isolated sandbox and never trigger a real draw or consume prizes.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Eye size={14} />}
            onClick={() => handleOpenPreview(activePresetId)}
            data-testid="preview-active-preset-btn"
          >
            Preview Active Style ({activePresetMeta.shortName})
          </Button>
        </div>
      </div>

      {/* 8-Preset Selector Grid */}
      <div
        data-testid="animation-preset-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(265px, 1fr))',
          gap: '12px',
        }}
      >
        {DRAW_ANIMATION_PRESETS.map((preset) => {
          const isSelected = preset.id === activePresetId;
          const isApplying = applyingId === preset.id;

          return (
            <div
              key={preset.id}
              data-testid={`animation-preset-card-${preset.id}`}
              data-selected={isSelected ? 'true' : 'false'}
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                borderRadius: '13px',
                padding: '12px',
                background: isSelected
                  ? 'linear-gradient(160deg, rgba(8, 35, 68, 0.96), rgba(6, 46, 58, 0.92))'
                  : 'rgba(7, 20, 40, 0.85)',
                border: isSelected
                  ? `1.5px solid ${preset.primaryColor}`
                  : '1px solid rgba(148, 163, 184, 0.16)',
                boxShadow: isSelected
                  ? `0 0 22px ${preset.primaryColor}33`
                  : '0 6px 16px rgba(2, 8, 20, 0.35)',
                transition: 'all 0.18s ease',
                gap: '10px',
              }}
            >
              <div>
                {/* Top Card Header */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '6px',
                    marginBottom: '8px',
                  }}
                >
                  <span
                    style={{
                      fontSize: '0.68rem',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      letterSpacing: '0.08em',
                      color: preset.primaryColor,
                    }}
                  >
                    Preset {preset.code} · {preset.badgeLabel}
                  </span>
                  {isSelected ? (
                    <Badge tone="green" data-testid={`preset-selected-indicator-${preset.id}`}>
                      ✓ Selected
                    </Badge>
                  ) : preset.isDefault ? (
                    <Badge tone="neutral">Default</Badge>
                  ) : null}
                </div>

                {/* Live Animated Miniature Thumbnail Canvas */}
                <div
                  onClick={() => handleOpenPreview(preset.id)}
                  title={`Click to preview ${preset.name}`}
                  style={{
                    position: 'relative',
                    width: '100%',
                    height: '96px',
                    borderRadius: '9px',
                    overflow: 'hidden',
                    border: '1px solid rgba(148, 163, 184, 0.2)',
                    cursor: 'pointer',
                    marginBottom: '9px',
                    background: '#041022',
                  }}
                >
                  <canvas
                    ref={(el) => {
                      miniCanvasRefs.current[preset.id] = el;
                    }}
                    width={240}
                    height={96}
                    style={{ width: '100%', height: '100%', display: 'block' }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      bottom: '6px',
                      left: '8px',
                      right: '8px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: '0.65rem',
                      fontWeight: 700,
                      color: '#e2e8f0',
                      background: 'rgba(4, 12, 26, 0.76)',
                      padding: '2px 7px',
                      borderRadius: '6px',
                      backdropFilter: 'blur(4px)',
                    }}
                  >
                    <span>{preset.motionSignature}</span>
                    <span style={{ color: '#38bdf8' }}>Preview ▸</span>
                  </div>
                </div>

                {/* Title & Description */}
                <div
                  style={{
                    fontSize: '0.9rem',
                    fontWeight: 800,
                    color: '#f8fafc',
                    marginBottom: '4px',
                  }}
                >
                  {preset.name}
                </div>
                <p
                  style={{
                    margin: 0,
                    fontSize: '0.74rem',
                    lineHeight: 1.42,
                    color: '#94a3b8',
                  }}
                >
                  {preset.description}
                </p>
              </div>

              {/* Card Action Buttons: Preview & Select/Apply */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1.15fr',
                  gap: '8px',
                  paddingTop: '8px',
                  borderTop: '1px solid rgba(148, 163, 184, 0.12)',
                }}
              >
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Eye size={13} />}
                  onClick={() => handleOpenPreview(preset.id)}
                  data-testid={`preview-preset-btn-${preset.id}`}
                >
                  Preview
                </Button>
                <Button
                  variant={isSelected ? 'success' : 'primary'}
                  size="sm"
                  isLoading={isApplying}
                  disabled={isSelected || isDrawRunning}
                  leftIcon={isSelected ? <Check size={13} /> : <Sparkles size={13} />}
                  onClick={() => void handleApplyPreset(preset.id)}
                  data-testid={`apply-preset-btn-${preset.id}`}
                >
                  {isSelected ? 'Selected' : 'Select / Apply'}
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      {/* =====================================================================
          ISOLATED FULL-STAGE PREVIEW MODAL (100% Mock Data — Never Draws!)
         ===================================================================== */}
      {previewPresetId && previewMeta && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Previewing ${previewMeta.name}`}
          data-testid="animation-preset-preview-modal"
          data-preview-preset={previewPresetId}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(2, 6, 18, 0.88)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div
            style={{
              width: 'min(1220px, 96vw)',
              maxHeight: '94vh',
              background: 'linear-gradient(165deg, #041022 0%, #071b34 100%)',
              border: `1.5px solid ${previewMeta.primaryColor}`,
              borderRadius: '18px',
              boxShadow: '0 24px 64px rgba(0, 0, 0, 0.78)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            {/* Modal Top Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px',
                padding: '14px 18px',
                borderBottom: '1px solid rgba(148, 163, 184, 0.16)',
                background: 'rgba(4, 12, 26, 0.92)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <Badge tone="gold">ISOLATED PREVIEW SANDBOX</Badge>
                <span style={{ fontSize: '0.96rem', fontWeight: 800, color: '#f8fafc' }}>
                  Preset {previewMeta.code}: {previewMeta.name}
                </span>
                <span style={{ fontSize: '0.76rem', color: '#94a3b8' }}>
                  ({previewMeta.motionSignature})
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {/* Quick Preset Switcher inside Modal */}
                <select
                  aria-label="Switch preview preset"
                  data-testid="modal-preset-switcher"
                  value={previewPresetId}
                  onChange={(e) =>
                    schedulePreviewSequence(e.target.value as DrawAnimationPresetId)
                  }
                  style={{
                    height: '32px',
                    padding: '0 10px',
                    borderRadius: '8px',
                    background: '#071B32',
                    border: '1px solid rgba(56, 189, 248, 0.35)',
                    color: '#f8fafc',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                  }}
                >
                  {DRAW_ANIMATION_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      Preset {p.code}: {p.name}
                    </option>
                  ))}
                </select>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<RotateCcw size={14} />}
                  onClick={handleReplayPreview}
                  data-testid="replay-preset-preview-btn"
                >
                  Replay Preview
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={isPreviewPaused ? <Play size={14} /> : <Pause size={14} />}
                  onClick={() => setIsPreviewPaused((p) => !p)}
                  disabled={isPreviewStopped}
                  data-testid="pause-preset-preview-btn"
                >
                  {isPreviewPaused ? 'Resume' : 'Pause'}
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Square size={14} />}
                  onClick={handleStopPreview}
                  data-testid="stop-preset-preview-btn"
                >
                  Stop Preview
                </Button>

                <Button
                  variant={previewPresetId === activePresetId ? 'success' : 'primary'}
                  size="sm"
                  leftIcon={<Check size={14} />}
                  disabled={previewPresetId === activePresetId || isDrawRunning}
                  onClick={() => void handleApplyPreset(previewPresetId)}
                  data-testid="apply-from-preview-btn"
                >
                  {previewPresetId === activePresetId ? 'Applied to Draw' : 'Apply This Preset'}
                </Button>

                <button
                  type="button"
                  onClick={handleClosePreviewModal}
                  aria-label="Close Preview"
                  data-testid="close-preset-preview-btn"
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    border: '1px solid rgba(148, 163, 184, 0.25)',
                    background: 'rgba(15, 23, 42, 0.8)',
                    color: '#cbd5e1',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* 6-Phase Interactive Preview Timeline Bar */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(6, minmax(110px, 1fr))',
                gap: '6px',
                padding: '10px 18px',
                background: 'rgba(7, 20, 40, 0.9)',
                borderBottom: '1px solid rgba(148, 163, 184, 0.14)',
              }}
            >
              {PREVIEW_PHASE_STEPS.map((step, idx) => {
                const isCurrent = !isPreviewStopped && previewPhaseIdx === idx;
                const isDone = !isPreviewStopped && previewPhaseIdx > idx;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => {
                      clearPreviewTimers();
                      setIsPreviewStopped(false);
                      setIsPreviewPaused(false);
                      setPreviewPhaseIdx(idx);
                      setPreviewNonce(Date.now());
                      setPreviewScene(step.scene);
                    }}
                    data-testid={`preview-phase-step-${step.id}`}
                    style={{
                      padding: '6px 8px',
                      borderRadius: '7px',
                      border: isCurrent
                        ? `1px solid ${previewMeta.primaryColor}`
                        : isDone
                          ? '1px solid rgba(16, 185, 129, 0.35)'
                          : '1px solid rgba(148, 163, 184, 0.14)',
                      background: isCurrent
                        ? 'rgba(0, 91, 172, 0.38)'
                        : isDone
                          ? 'rgba(16, 185, 129, 0.1)'
                          : 'rgba(15, 23, 42, 0.55)',
                      color: isCurrent ? '#f8fafc' : isDone ? '#10b981' : '#94a3b8',
                      fontSize: '0.71rem',
                      fontWeight: isCurrent ? 800 : 600,
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    {step.label}
                  </button>
                );
              })}
            </div>

            {/* 16:9 Scaled Stage Viewport */}
            <div
              ref={previewViewportRef}
              style={{
                position: 'relative',
                width: '100%',
                aspectRatio: '16 / 9',
                maxHeight: 'calc(94vh - 155px)',
                background: '#020817',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <BcaStageDisplay
                  currentScene={previewScene}
                  activePrize={effectivePreviewPrize}
                  poolSize={effectivePreviewBibs.length}
                  countdown={3}
                  drawNumber={1}
                  totalDrawsForPrize={effectivePreviewPrize.quantity}
                  completedDrawsForPrize={0}
                  sampleBibs={effectivePreviewBibs}
                  winner={
                    previewScene === 'NUMBER_SELECTION' ||
                    previewScene === 'WINNER_REVEAL' ||
                    previewScene === 'WINNER_CONFIRMED'
                      ? effectivePreviewWinner
                      : null
                  }
                  winners={
                    previewScene === 'NUMBER_SELECTION' ||
                    previewScene === 'WINNER_REVEAL' ||
                    previewScene === 'WINNER_CONFIRMED'
                      ? [effectivePreviewWinner]
                      : undefined
                  }
                  animationSettings={isolatedPreviewSettings}
                  isPreviewSimulation={true}
                  previewRunNonce={previewNonce}
                  overrideScale={previewScale}
                  isEmbeddedPreview={true}
                  isPaused={isPreviewPaused}
                />
              </div>

              {isPreviewStopped && (
                <div
                  data-testid="preview-stopped-overlay"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: 'rgba(2, 8, 23, 0.76)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '12px',
                    zIndex: 30,
                  }}
                >
                  <div style={{ fontSize: '1rem', fontWeight: 800, color: '#f8fafc' }}>
                    Preview Stopped (Ready State)
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    leftIcon={<Play size={14} />}
                    onClick={handleReplayPreview}
                  >
                    Replay Full Sequence
                  </Button>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div
              style={{
                padding: '10px 18px',
                background: 'rgba(4, 12, 26, 0.95)',
                borderTop: '1px solid rgba(148, 163, 184, 0.14)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
                fontSize: '0.74rem',
                color: '#94a3b8',
              }}
            >
              <span>
                🔒 <strong>Production Safe:</strong> Running on isolated mock data (#202688). Zero
                database writes, zero prize deductions, and zero impact on the live Stage Screen.
              </span>
              <span>Click any phase step above to jump directly to that moment.</span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
