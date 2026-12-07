import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Orbit,
  Play,
  Box,
  Sparkles,
  RotateCcw,
  Save,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Monitor,
  Gauge,
  Hash,
  Layers,
  Lock,
  AlertCircle,
  Eye,
  RefreshCw,
  Gift,
  Trophy,
} from 'lucide-react';
import type {
  CanonicalStageScene,
  DigitRevealDirection,
  DrawAnimationSettings,
  DrawRecord,
  DrawSettings,
  GrandPrizeExperienceSettings,
  GrandPrizeIntensityPreset,
  OrbitDirection,
  ParticleDensityLevel,
  PresentationTimingTemplateId,
  Prize,
  RenderingQuality,
  SlideshowPageOrder,
  SlideshowTransitionStyle,
  WelcomeSlideId,
  WinningCandidate,
} from '@/types';
import {
  ANIMATION_SETTING_BOUNDS,
  DEFAULT_ANIMATION_SETTINGS,
  DEFAULT_GRAND_PRIZE_EXPERIENCE_SETTINGS,
  DEFAULT_STAGE_BRANDING,
  GRAND_PRIZE_EXPERIENCE_BOUNDS,
  PRESENTATION_TIMING_TEMPLATES,
  applyGrandPrizeIntensityPreset,
  applyPresentationTimingTemplate,
  detectActivePresentationTimingTemplate,
  resolveBurstParticleCount,
  resolveDrawSchedule,
  resolveGrandPrizeExperienceSettings,
  sanitizeAnimationSettings,
} from '@/constants/animationSettings';
import { StorageService } from '@/services/storage';
import { stageSync } from '@/services/stageSync';
import { Backdrop } from '@/components/stage/bca/Backdrop';
import { WelcomeSlideshow } from '@/components/stage/bca/WelcomeSlideshow';
import { GrandDrawMachine } from '@/components/stage/grand-draw/GrandDrawMachine';
import { Tabs } from '@/components/ui';
import { Button } from '@/components/common/Button';

export interface AnimationSettingsPageProps {
  onSettingsSaved?: () => void;
}

const PREVIEW_DUMMY_PRIZE: Prize = {
  id: 'preview-dummy-prize',
  name: 'LUCKY RUNNER HYDRO PACK',
  description: 'Non-destructive CRM animation preview — creates zero draw records.',
  prize_tier: 'grand',
  quantity: 1,
  remaining_quantity: 1,
  display_order: 0,
  created_at: '2026-01-01T00:00:00.000Z',
};

const PREVIEW_DUMMY_WINNER: WinningCandidate = {
  drawId: 'preview-sim-000969',
  bibNumber: '000969',
  participantName: 'PATRICIA WILSON',
  category: '42K FULL MARATHON',
  prizeName: 'LUCKY RUNNER HYDRO PACK',
  prizeTier: 'grand',
};

const PREVIEW_SAMPLE_BIBS = [
  '000042',
  '000108',
  '000219',
  '000334',
  '000451',
  '000578',
  '000612',
  '000745',
  '000830',
  '000914',
  '000167',
  '000293',
  '000504',
  '000688',
  '000799',
  '000982',
  '000125',
  '000376',
  '000629',
  '000844',
];

interface SliderControlProps {
  label: string;
  description: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (next: number) => void;
  testId?: string;
}

const SliderControl: React.FC<SliderControlProps> = ({
  label,
  description,
  value,
  min,
  max,
  step,
  unit,
  onChange,
  testId,
}) => {
  return (
    <div className="p-3 rounded-md bg-[#091D35] border border-[#1B3654] space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-xs font-medium text-[#F5F8FC]">{label}</div>
          <div className="text-[11px] text-[#9BAFC2]">{description}</div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={value}
            onChange={(e) => {
              const parsed = Number(e.target.value);
              if (Number.isFinite(parsed)) {
                onChange(Math.min(max, Math.max(min, parsed)));
              }
            }}
            data-testid={testId ? `${testId}-number` : undefined}
            className="w-20 h-7 px-2 rounded bg-[#071B32] border border-[#1B3654] text-right font-mono text-xs text-[#F5F8FC] focus:outline-none focus:border-[#20B8A0]"
          />
          <span className="font-mono text-[11px] text-[#9BAFC2] w-9">{unit}</span>
        </div>
      </div>

      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        data-testid={testId}
        className="w-full h-1.5 rounded-lg appearance-none bg-[#1B3654] accent-[#20B8A0] cursor-pointer"
      />

      <div className="flex justify-between font-mono text-[10px] text-[#9BAFC2]/70">
        <span>
          {min}
          {unit}
        </span>
        <span>
          {max}
          {unit}
        </span>
      </div>
    </div>
  );
};

type SettingsTab =
  | 'branding'
  | 'slideshow'
  | 'prize-showcase'
  | 'gift-box'
  | 'bib-orbit'
  | 'number-reveal'
  | 'grand-prize';

export const AnimationSettingsPage: React.FC<AnimationSettingsPageProps> = ({
  onSettingsSaved,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('branding');
  const [fullDbSettings, setFullDbSettings] = useState<DrawSettings | null>(null);
  const [draft, setDraft] = useState<DrawAnimationSettings>(() =>
    stageSync.getAnimationSettings()
  );
  const [savedSnapshotJson, setSavedSnapshotJson] = useState<string>(() =>
    JSON.stringify(stageSync.getAnimationSettings())
  );
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Embedded Live Preview Bench state (strictly local simulation; never generates real winners)
  const [previewScene, setPreviewScene] = useState<CanonicalStageScene>('READY');
  const [previewNonce, setPreviewNonce] = useState<number>(1);
  const [previewGrandNonce, setPreviewGrandNonce] = useState<number>(0);
  const [previewSlideOverride, setPreviewSlideOverride] = useState<WelcomeSlideId | null>(null);
  const [previewSlideNonce, setPreviewSlideNonce] = useState<number>(0);
  const [previewOnlyBoxShake, setPreviewOnlyBoxShake] = useState<boolean>(false);
  const [previewStartAtDigitPhase, setPreviewStartAtDigitPhase] = useState<boolean>(false);
  const [activePreviewLabel, setActivePreviewLabel] = useState<string>('SIAGA · KOTAK TERTUTUP');
  const [mirrorToStageProjector, setMirrorToStageProjector] = useState<boolean>(false);
  const previewTimersRef = useRef<number[]>([]);
  const previewViewportRef = useRef<HTMLDivElement | null>(null);
  const hasUserEditedRef = useRef<boolean>(false);
  const [previewScale, setPreviewScale] = useState<number>(0.26);
  const [dbPrizes, setDbPrizes] = useState<Prize[]>([]);
  const [previewConfirmedWinners, setPreviewConfirmedWinners] = useState<DrawRecord[]>([]);
  const [previewEligibleCount, setPreviewEligibleCount] = useState<number>(0);

  const clearPreviewTimers = useCallback(() => {
    previewTimersRef.current.forEach((tid) => window.clearTimeout(tid));
    previewTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      previewTimersRef.current.forEach((tid) => window.clearTimeout(tid));
      previewTimersRef.current = [];
    };
  }, []);

  useEffect(() => {
    Promise.all([
      StorageService.getSettings(),
      StorageService.getPrizes(),
      StorageService.getStagePublicData(),
    ])
      .then(([loaded, prizeRows, publicData]) => {
        setFullDbSettings(loaded);
        const clean = sanitizeAnimationSettings(loaded.animation_settings);
        if (!hasUserEditedRef.current) {
          setDraft(clean);
          setSavedSnapshotJson(JSON.stringify(clean));
        }
        setDbPrizes(prizeRows.filter((p) => p.status !== 'archived'));
        setPreviewConfirmedWinners(
          (publicData.confirmed_winners ?? []).filter(
            (d) => d.draw_status === 'confirmed' && d.call_status !== 'skipped'
          )
        );
        setPreviewEligibleCount(publicData.eligible_pool_count);
      })
      .catch(() => {});

    const unsubPrizes = stageSync.subscribePrizes((ev) => {
      setDbPrizes(ev.prizes.filter((p) => p.status !== 'archived'));
    });
    return () => {
      unsubPrizes();
    };
  }, []);

  useEffect(() => {
    const el = previewViewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateScale = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40) {
        setPreviewScale(rect.width / 1920);
      }
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const updateField = useCallback(
    <K extends keyof DrawAnimationSettings>(key: K, value: DrawAnimationSettings[K]) => {
      hasUserEditedRef.current = true;
      setDraft((prev) => ({
        ...prev,
        [key]: value,
      }));
      if (String(key).startsWith('slideshow')) {
        setPreviewSlideOverride(null);
      }
      setFeedback(null);
    },
    []
  );

  const gpDraft = useMemo(
    () => resolveGrandPrizeExperienceSettings(draft),
    [draft]
  );

  const updateGrandPrizeField = useCallback(
    <K extends keyof GrandPrizeExperienceSettings>(
      key: K,
      value: GrandPrizeExperienceSettings[K]
    ) => {
      hasUserEditedRef.current = true;
      setDraft((prev) => {
        const currentGp = resolveGrandPrizeExperienceSettings(prev);
        const nextGp: GrandPrizeExperienceSettings = {
          ...currentGp,
          [key]: value,
        };
        return {
          ...prev,
          grandPrizeExperience: nextGp,
        };
      });
      setFeedback(null);
    },
    []
  );

  const handleSelectGrandPreset = useCallback((preset: GrandPrizeIntensityPreset) => {
    setDraft((prev) => {
      const currentGp = resolveGrandPrizeExperienceSettings(prev);
      const nextGp = applyGrandPrizeIntensityPreset(currentGp, preset);
      return {
        ...prev,
        grandPrizeExperience: nextGp,
      };
    });
    setFeedback({
      type: 'success',
      message: `Preset intensitas Grand Prize "${preset.toUpperCase()}" diterapkan. Anda tetap dapat menyesuaikan setiap parameter secara manual.`,
    });
  }, []);

  const schedule = useMemo(
    () => resolveDrawSchedule(draft, PREVIEW_DUMMY_WINNER.bibNumber.length),
    [draft]
  );
  const activePresentationTemplate = useMemo(
    () => detectActivePresentationTimingTemplate(draft),
    [draft]
  );
  const burstParticleCount = useMemo(() => resolveBurstParticleCount(draft), [draft]);
  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(draft) !== savedSnapshotJson,
    [draft, savedSnapshotJson]
  );

  const publishOptionalStageMirror = useCallback(
    (scene: CanonicalStageScene, cfg: DrawAnimationSettings) => {
      if (!mirrorToStageProjector) return;
      const snap = stageSync.getSnapshot();
      // Never interrupt a real in-flight draw on the projector!
      if (
        !snap.isPreviewSimulation &&
        (snap.scene === 'COUNTDOWN' ||
          snap.scene === 'BOX_ANIMATION' ||
          snap.scene === 'NUMBER_SELECTION' ||
          snap.scene === 'BOX_REVEAL')
      ) {
        return;
      }
      stageSync.publishAnimationSettings(cfg);
      stageSync.publish(scene, {
        prize: PREVIEW_DUMMY_PRIZE,
        poolSize: 1000,
        countdown: 0,
        drawNumber: 1,
        totalDrawsForPrize: 1,
        completedDrawsForPrize: 0,
        winner: PREVIEW_DUMMY_WINNER,
        sampleBibs: PREVIEW_SAMPLE_BIBS,
        animationSettingsSnapshot: cfg,
        isPreviewSimulation: true,
      });
    },
    [mirrorToStageProjector]
  );

  /**
   * PREVIEW COMPLETE SEQUENCE (Scenes 01 -> 02 -> 03 -> 04 -> 05 -> 06)
   */
  const handlePreviewCompleteSequence = () => {
    clearPreviewTimers();
    const cfg = sanitizeAnimationSettings(draft);
    const sched = resolveDrawSchedule(cfg, PREVIEW_DUMMY_WINNER.bibNumber.length);

    setPreviewOnlyBoxShake(false);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewScene('BOX_ANIMATION');
    setActivePreviewLabel('ADEGAN 01–02: ORBIT BIB & PENYERAPAN KE KOTAK');
    publishOptionalStageMirror('BOX_ANIMATION', cfg);

    const tBoxOpen = window.setTimeout(() => {
      setPreviewScene('BOX_REVEAL');
      setActivePreviewLabel('ADEGAN 03: PEMBUKAAN KOTAK UNDIAN BCA');
      publishOptionalStageMirror('BOX_REVEAL', cfg);
    }, Math.round(sched.tBoxRevealStartSec * 1000));

    const tReelSpin = window.setTimeout(() => {
      setPreviewScene('NUMBER_SELECTION');
      setActivePreviewLabel('ADEGAN 04: REEL VERTIKAL 3-KARTU (000968 · 000969 · 000970)');
      publishOptionalStageMirror('NUMBER_SELECTION', cfg);
    }, Math.round(sched.tSelectionStartSec * 1000));

    const tDigits = window.setTimeout(() => {
      setActivePreviewLabel('ADEGAN 05: PENGUNCIAN DIGIT BERTAHAP (0→0→0→9→6→9)');
    }, Math.round(sched.tDigitRevealStartSec * 1000));

    const tWinner = window.setTimeout(() => {
      setPreviewScene('WINNER_REVEAL');
      setActivePreviewLabel('ADEGAN 06: PENGUMUMAN PEMENANG (000969 · PATRICIA WILSON)');
      publishOptionalStageMirror('WINNER_REVEAL', cfg);
    }, Math.round(sched.tWinnerRevealStartSec * 1000));

    previewTimersRef.current.push(tBoxOpen, tReelSpin, tDigits, tWinner);
  };

  /**
   * PREVIEW ANIMATION (Targeted Quick Preview of 3-Card Vertical Reel -> Digit Lock -> Winner Reveal)
   */
  const handlePreviewReelAndDigits = () => {
    clearPreviewTimers();
    const cfg = sanitizeAnimationSettings(draft);
    const sched = resolveDrawSchedule(cfg, PREVIEW_DUMMY_WINNER.bibNumber.length);

    setPreviewOnlyBoxShake(false);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewScene('BOX_REVEAL');
    setActivePreviewLabel('ADEGAN 03: PEMBUKAAN TUTUP KOTAK VERTIKAL');
    publishOptionalStageMirror('BOX_REVEAL', cfg);

    const openMs = Math.round(sched.boxOpeningSec * 1000);

    const tReel = window.setTimeout(() => {
      setPreviewScene('NUMBER_SELECTION');
      setActivePreviewLabel('ADEGAN 04: REEL VERTIKAL 3-KARTU');
      publishOptionalStageMirror('NUMBER_SELECTION', cfg);
    }, openMs);

    const tDigits = window.setTimeout(() => {
      setActivePreviewLabel('ADEGAN 05: PENGUNCIAN DIGIT SATU PER SATU (000969)');
    }, openMs + Math.round(sched.reelSpinSec * 1000));

    const tReveal = window.setTimeout(() => {
      setPreviewScene('WINNER_REVEAL');
      setActivePreviewLabel('ADEGAN 06: PENGUMUMAN PEMENANG AKHIR');
      publishOptionalStageMirror('WINNER_REVEAL', cfg);
    }, openMs + Math.round(sched.selectionPhaseTotalSec * 1000));

    previewTimersRef.current.push(tReel, tDigits, tReveal);
  };

  /**
   * QUICK PREVIEW: Orbit & Convergence Only
   */
  const handlePreviewOrbitOnly = () => {
    clearPreviewTimers();
    const cfg = sanitizeAnimationSettings(draft);
    const sched = resolveDrawSchedule(cfg, PREVIEW_DUMMY_WINNER.bibNumber.length);

    setPreviewOnlyBoxShake(false);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewScene('BOX_ANIMATION');
    setActivePreviewLabel('PREVIEW: ORBIT & CONVERGENCE INTO BOX');
    publishOptionalStageMirror('BOX_ANIMATION', cfg);

    const tOpen = window.setTimeout(() => {
      setPreviewScene('BOX_REVEAL');
      setActivePreviewLabel('PREVIEW: VERTICAL LID LIFT');
      publishOptionalStageMirror('BOX_REVEAL', cfg);
    }, Math.round(sched.tBoxRevealStartSec * 1000));

    previewTimersRef.current.push(tOpen);
  };

  /**
   * QUICK PREVIEW: Box Seal, Shake & Burst Opening
   */
  const handlePreviewBoxOpening = () => {
    clearPreviewTimers();
    const cfg = sanitizeAnimationSettings(draft);

    setPreviewOnlyBoxShake(true);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewScene('BOX_ANIMATION');
    setActivePreviewLabel('PREVIEW: LID SNAP SHUT & BOX SHAKE');
    publishOptionalStageMirror('BOX_ANIMATION', cfg);

    const openDelayMs = Math.round(cfg.boxShakeDuration * 1000);
    const tOpen = window.setTimeout(() => {
      setPreviewScene('BOX_REVEAL');
      setActivePreviewLabel('PREVIEW: LID POP-OFF & SUNBURST RAYS');
      publishOptionalStageMirror('BOX_REVEAL', cfg);
    }, openDelayMs);

    previewTimersRef.current.push(tOpen);
  };

  /**
   * QUICK PREVIEW: Welcome Screen — 3D Elliptical Prize Orbit (Orbital Prize Showcase)
   */
  const handlePreviewWelcomePrizeOrbit = () => {
    clearPreviewTimers();
    const cfg = sanitizeAnimationSettings(draft);
    setPreviewOnlyBoxShake(false);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewSlideOverride('orbital-prize-showcase');
    setPreviewSlideNonce((n) => n + 1);
    setPreviewScene('WELCOME');
    setActivePreviewLabel(
      `WELCOME PRIZE ORBIT (${cfg.prizeFrontHoldDuration.toFixed(2)}s FRONT HOLD)`
    );
    if (mirrorToStageProjector) {
      stageSync.setSlideshowActiveSlide('orbital-prize-showcase');
    }
    publishOptionalStageMirror('WELCOME', cfg);
  };

  /**
   * QUICK PREVIEW: Grand Prize Spotlight Animation (Approach -> Entrance -> 4s Hold -> Exit)
   * Purely visual simulation — never creates a real draw or winner record.
   */
  const handlePreviewGrandPrizeAnimation = () => {
    clearPreviewTimers();
    const cfg = sanitizeAnimationSettings({
      ...draft,
      enableGrandPrizeAnimation: true,
    });
    setPreviewOnlyBoxShake(false);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewGrandNonce((n) => n + 1);
    setPreviewSlideOverride('orbital-prize-showcase');
    setPreviewSlideNonce((n) => n + 1);
    setPreviewScene('WELCOME');
    setActivePreviewLabel(
      `GRAND PRIZE SPOTLIGHT (${cfg.grandPrizeHoldDuration.toFixed(2)}s HOLD · ${cfg.grandPrizeScaleMultiplier.toFixed(2)}x SCALE)`
    );
    if (mirrorToStageProjector) {
      stageSync.setSlideshowActiveSlide('orbital-prize-showcase');
    }
    publishOptionalStageMirror('WELCOME', cfg);
  };

  /**
   * QUICK PREVIEW: Welcome Slideshow — PAGE_1_MARATHON_BRAND_WELCOME
   */
  const handlePreviewSlideshowBrandWelcome = () => {
    clearPreviewTimers();
    const cfg = sanitizeAnimationSettings(draft);
    setPreviewOnlyBoxShake(false);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewSlideOverride('brand-welcome');
    setPreviewSlideNonce((n) => n + 1);
    setPreviewScene('WELCOME');
    setActivePreviewLabel(
      `WELCOME SLIDESHOW · PAGE 1: BRAND WELCOME (${cfg.slideshowBrandWelcomeDuration}s)`
    );
    if (mirrorToStageProjector) {
      stageSync.setSlideshowActiveSlide('brand-welcome');
    }
    publishOptionalStageMirror('WELCOME', cfg);
  };

  /**
   * QUICK PREVIEW: Welcome Slideshow — PAGE_2_ORBITAL_PRIZE_SHOWCASE
   */
  const handlePreviewSlideshowOrbitalShowcase = () => {
    clearPreviewTimers();
    const cfg = sanitizeAnimationSettings(draft);
    setPreviewOnlyBoxShake(false);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewSlideOverride('orbital-prize-showcase');
    setPreviewSlideNonce((n) => n + 1);
    setPreviewScene('WELCOME');
    setActivePreviewLabel(
      `WELCOME SLIDESHOW · PAGE 2: ORBITAL PRIZE SHOWCASE (${cfg.slideshowOrbitalShowcaseDuration}s)`
    );
    if (mirrorToStageProjector) {
      stageSync.setSlideshowActiveSlide('orbital-prize-showcase');
    }
    publishOptionalStageMirror('WELCOME', cfg);
  };

  /**
   * QUICK PREVIEW: Welcome Slideshow — PAGE_3_PRIZE_WINNER_OVERVIEW
   */
  const handlePreviewSlideshowOverview = () => {
    clearPreviewTimers();
    const cfg = sanitizeAnimationSettings(draft);
    setPreviewOnlyBoxShake(false);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewSlideOverride('prize-winner-overview');
    setPreviewSlideNonce((n) => n + 1);
    setPreviewScene('WELCOME');
    setActivePreviewLabel(
      `WELCOME SLIDESHOW · HASIL UNDIAN & DAFTAR HADIAH (${cfg.slideshowOverviewDuration}s)`
    );
    if (mirrorToStageProjector) {
      stageSync.setSlideshowActiveSlide('prize-winner-overview');
    }
    publishOptionalStageMirror('WELCOME', cfg);
  };

  /**
   * OPERATOR ACTION: Manually open Prize & Winner Overview on live Projector Stage
   */
  const handleOpenOverviewOnProjector = () => {
    clearPreviewTimers();
    const cfg = sanitizeAnimationSettings(draft);
    setPreviewOnlyBoxShake(false);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewSlideOverride('prize-winner-overview');
    setPreviewSlideNonce((n) => n + 1);
    setPreviewScene('WELCOME');
    setActivePreviewLabel(
      `PROJECTOR LIVE · HASIL UNDIAN & DAFTAR HADIAH (${cfg.slideshowOverviewDuration}s)`
    );
    stageSync.publishAnimationSettings(cfg);
    stageSync.setSlideshowActiveSlide('prize-winner-overview');
    setFeedback({
      type: 'success',
      message: 'Prize & Winner Overview (Hasil Undian & Daftar Hadiah) opened on projector stage.',
    });
  };

  /**
   * QUICK PREVIEW: Welcome Slideshow — Today's Prizes
   */
  const handlePreviewSlideshowPage2 = () => {
    clearPreviewTimers();
    const cfg = sanitizeAnimationSettings(draft);
    setPreviewOnlyBoxShake(false);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewSlideOverride('prizes');
    setPreviewSlideNonce((n) => n + 1);
    setPreviewScene('WELCOME');
    setActivePreviewLabel(
      `WELCOME SLIDESHOW · TODAY'S PRIZES (${cfg.slideshowPage2Duration}s)`
    );
    if (mirrorToStageProjector) {
      stageSync.setSlideshowActiveSlide('prizes');
    }
    publishOptionalStageMirror('WELCOME', cfg);
  };

  const previewWelcomePrizes = useMemo<Prize[]>(() => {
    if (dbPrizes.some((p) => p.prize_tier === 'grand')) {
      return dbPrizes;
    }
    // Visual-only fallback when previewing Grand Prize Animation and no DB prize is marked 'grand'
    return [
      ...dbPrizes,
      {
        ...PREVIEW_DUMMY_PRIZE,
        id: 'preview-grand-spotlight-card',
        name: 'CHAMPIONSHIP GRAND PRIZE',
        description: 'Visual-only Grand Prize spotlight preview — zero database changes.',
        prize_tier: 'grand',
        display_order: 999,
      },
    ];
  }, [dbPrizes]);

  /**
   * GRAND PRIZE PREVIEW 1: Preview Box Idle (Entrance from above + shockwave + multi-layer glow & floating gold particles)
   */
  const handlePreviewGrandBoxIdle = () => {
    clearPreviewTimers();
    const cfg = sanitizeAnimationSettings({
      ...draft,
      grandPrizeExperience: {
        ...resolveGrandPrizeExperienceSettings(draft),
        enabled: true,
      },
    });
    setPreviewOnlyBoxShake(false);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewScene('READY');
    setActivePreviewLabel(
      `GRAND PRIZE · BOX ENTRANCE, SHOCKWAVE & IDLE (${cfg.grandPrizeExperience?.intensityPreset?.toUpperCase() || 'HIGH'})`
    );
    publishOptionalStageMirror('READY', cfg);
  };

  /**
   * GRAND PRIZE PREVIEW 2: Preview Box Opening (Shake -> Golden Light Explosion & Radial Glow)
   */
  const handlePreviewGrandBoxOpening = () => {
    clearPreviewTimers();
    const gp = resolveGrandPrizeExperienceSettings(draft);
    const cfg = sanitizeAnimationSettings({
      ...draft,
      grandPrizeExperience: {
        ...gp,
        enabled: true,
      },
    });
    setPreviewOnlyBoxShake(true);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewScene('BOX_ANIMATION');
    setActivePreviewLabel('GRAND PRIZE · BOX SEAL & HIGH-ENERGY SHAKE');
    publishOptionalStageMirror('BOX_ANIMATION', cfg);

    const openDelayMs = Math.round(cfg.boxShakeDuration * 1000);
    const tOpen = window.setTimeout(() => {
      setPreviewScene('BOX_REVEAL');
      setActivePreviewLabel(
        `GRAND PRIZE · GOLDEN LIGHT EXPLOSION & RADIAL GLOW (${gp.boxOpeningAnimationDuration.toFixed(2)}s)`
      );
      publishOptionalStageMirror('BOX_REVEAL', cfg);
    }, openDelayMs);

    previewTimersRef.current.push(tOpen);
  };

  /**
   * GRAND PRIZE PREVIEW 3: Preview Confetti Explosion (Multi-wave confetti + top golden shower)
   */
  const handlePreviewGrandConfettiExplosion = () => {
    clearPreviewTimers();
    const gp = resolveGrandPrizeExperienceSettings(draft);
    const cfg = sanitizeAnimationSettings({
      ...draft,
      grandPrizeExperience: {
        ...gp,
        enabled: true,
        confettiEnabled: true,
      },
    });
    setPreviewOnlyBoxShake(false);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewScene('WINNER_REVEAL');
    setActivePreviewLabel(
      `GRAND PRIZE · CONFETTI EXPLOSION (${gp.celebrationWavesCount} WAVES · ${gp.confettiParticleQuantity} PARTICLES)`
    );
    publishOptionalStageMirror('WINNER_REVEAL', cfg);
  };

  /**
   * GRAND PRIZE PREVIEW 4: Preview Winner Celebration (6-Digit Lock -> 8-Phase Grand Prize Celebration)
   */
  const handlePreviewGrandWinnerCelebration = () => {
    clearPreviewTimers();
    const gp = resolveGrandPrizeExperienceSettings(draft);
    const cfg = sanitizeAnimationSettings({
      ...draft,
      grandPrizeExperience: {
        ...gp,
        enabled: true,
      },
    });
    const sched = resolveDrawSchedule(cfg, PREVIEW_DUMMY_WINNER.bibNumber.length, true);

    setPreviewOnlyBoxShake(false);
    setPreviewStartAtDigitPhase(true);
    setPreviewNonce((n) => n + 1);
    setPreviewScene('NUMBER_SELECTION');
    setActivePreviewLabel('GRAND PRIZE · 6-DIGIT LOCK & BADGE REVEAL');
    publishOptionalStageMirror('NUMBER_SELECTION', cfg);

    const tReveal = window.setTimeout(() => {
      setPreviewScene('WINNER_REVEAL');
      setActivePreviewLabel(
        `GRAND PRIZE · 8-PHASE WINNER CELEBRATION (${gp.intensityPreset.toUpperCase()} PRESET)`
      );
      publishOptionalStageMirror('WINNER_REVEAL', cfg);
    }, Math.round(sched.digitRevealTotalSec * 1000));

    previewTimersRef.current.push(tReveal);
  };

  /**
   * GRAND PRIZE PREVIEW 5: Preview Complete Grand Prize Sequence
   */
  const handlePreviewCompleteGrandPrizeSequence = () => {
    clearPreviewTimers();
    const gp = resolveGrandPrizeExperienceSettings(draft);
    const cfg = sanitizeAnimationSettings({
      ...draft,
      grandPrizeExperience: {
        ...gp,
        enabled: true,
      },
    });
    const sched = resolveDrawSchedule(cfg, PREVIEW_DUMMY_WINNER.bibNumber.length, true);

    setPreviewOnlyBoxShake(false);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewScene('BOX_ANIMATION');
    setActivePreviewLabel('GRAND PRIZE · SCENE 01–02: BIB ORBIT & CONVERGENCE');
    publishOptionalStageMirror('BOX_ANIMATION', cfg);

    const tBoxOpen = window.setTimeout(() => {
      setPreviewScene('BOX_REVEAL');
      setActivePreviewLabel('GRAND PRIZE · SCENE 03: GOLDEN LIGHT EXPLOSION OPENING');
      publishOptionalStageMirror('BOX_REVEAL', cfg);
    }, Math.round(sched.tBoxRevealStartSec * 1000));

    const tReelSpin = window.setTimeout(() => {
      setPreviewScene('NUMBER_SELECTION');
      setActivePreviewLabel('GRAND PRIZE · SCENE 04–05: 6-DIGIT ROLLING & BADGE REVEAL');
      publishOptionalStageMirror('NUMBER_SELECTION', cfg);
    }, Math.round(sched.tSelectionStartSec * 1000));

    const tWinner = window.setTimeout(() => {
      setPreviewScene('WINNER_REVEAL');
      setActivePreviewLabel(
        `GRAND PRIZE · SCENE 06: EXCLUSIVE WINNER CELEBRATION (${gp.intensityPreset.toUpperCase()})`
      );
      publishOptionalStageMirror('WINNER_REVEAL', cfg);
    }, Math.round(sched.tWinnerRevealStartSec * 1000));

    previewTimersRef.current.push(tBoxOpen, tReelSpin, tWinner);
  };

  const handleResetPreviewStage = () => {
    clearPreviewTimers();
    setPreviewOnlyBoxShake(false);
    setPreviewStartAtDigitPhase(false);
    setPreviewNonce((n) => n + 1);
    setPreviewScene('READY');
    setActivePreviewLabel('SIAGA · KOTAK TERTUTUP');
    if (mirrorToStageProjector) {
      publishOptionalStageMirror('READY', draft);
    }
  };

  const handleResetDefaults = () => {
    setDraft((prev) => ({
      ...DEFAULT_ANIMATION_SETTINGS,
      grandPrizeExperience: resolveGrandPrizeExperienceSettings(prev),
    }));
    setFeedback({
      type: 'success',
      message:
        'Pengaturan Branding & Animasi Standar dikembalikan ke nilai bawaan (pengaturan Grand Prize tetap dipertahankan). Klik "Simpan Pengaturan" untuk menerapkan.',
    });
  };

  const handleResetGrandPrizeDefaults = () => {
    setDraft((prev) => ({
      ...prev,
      grandPrizeExperience: {
        ...DEFAULT_GRAND_PRIZE_EXPERIENCE_SETTINGS,
        confettiColorPalette: [...DEFAULT_GRAND_PRIZE_EXPERIENCE_SETTINGS.confettiColorPalette],
        particleColorPalette: [...DEFAULT_GRAND_PRIZE_EXPERIENCE_SETTINGS.particleColorPalette],
      },
    }));
    setFeedback({
      type: 'success',
      message:
        'Pengaturan khusus Grand Prize dikembalikan ke nilai bawaan tanpa mengubah animasi reguler. Klik "Simpan Pengaturan" untuk menerapkan.',
    });
  };

  const handleResetBrandingDefaults = () => {
    setDraft((prev) => ({
      ...prev,
      tagline: DEFAULT_STAGE_BRANDING.tagline,
      showTagline: DEFAULT_STAGE_BRANDING.showTagline,
    }));
    setFeedback({
      type: 'success',
      message: 'Teks deskripsi Layar Pembuka dikembalikan ke nilai bawaan. Klik "Simpan Perubahan" untuk menerapkan.',
    });
  };

  const persistAnimationSettings = useCallback(
    async (targetDraft: DrawAnimationSettings, customSuccessMessage?: string) => {
      setIsSaving(true);
      setFeedback(null);
      try {
        const clean = sanitizeAnimationSettings(targetDraft);
        const sched = resolveDrawSchedule(clean);
        const currentSettings = fullDbSettings ?? (await StorageService.getSettings());
        const nextSettings: DrawSettings = {
          ...currentSettings,
          animation_duration_seconds: Math.round(sched.totalSequenceAfterCountdownSec),
          animation_config_json: JSON.stringify(clean),
          animation_settings: clean,
        };

        await StorageService.updateSettings(nextSettings);
        stageSync.publishAnimationSettings(clean);
        setPreviewSlideOverride(null);
        if (stageSync.getSnapshot().scene === 'WELCOME') {
          stageSync.publish('WELCOME', {
            animationSettingsSnapshot: undefined,
            activeWelcomeSlide: undefined,
            slideshowManualNonce: undefined,
          });
        }

        setFullDbSettings(nextSettings);
        setDraft(clean);
        setSavedSnapshotJson(JSON.stringify(clean));
        onSettingsSaved?.();

        setFeedback({
          type: 'success',
          message:
            customSuccessMessage ??
            'Pengaturan Presentasi & Animasi berhasil disimpan ke database dan disinkronkan ke layar Proyektor.',
        });
      } catch (err) {
        setFeedback({
          type: 'error',
          message: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan animasi.',
        });
      } finally {
        setIsSaving(false);
      }
    },
    [fullDbSettings, onSettingsSaved]
  );

  const handleSaveSettings = () => persistAnimationSettings(draft);

  const handleSelectPresentationTemplate = useCallback(
    (templateId: PresentationTimingTemplateId, saveImmediately: boolean = false) => {
      hasUserEditedRef.current = true;
      const templateMeta = PRESENTATION_TIMING_TEMPLATES[templateId];
      const nextDraft = applyPresentationTimingTemplate(draft, templateId);
      setDraft(nextDraft);

      if (saveImmediately) {
        void persistAnimationSettings(
          nextDraft,
          `${templateMeta.label} diterapkan pada Orbit Nomor BIB & Penguncian Nomor, lalu disimpan ke proyektor.`
        );
        return;
      }

      setFeedback({
        type: 'success',
        message: `${templateMeta.label} diterapkan (hanya mengubah Orbit Nomor BIB & Penguncian Nomor). Klik "Simpan Pengaturan" untuk menerapkan ke proyektor.`,
      });
    },
    [draft, persistAnimationSettings]
  );

  const b = ANIMATION_SETTING_BOUNDS;

  return (
    <div
      className="max-w-[1600px] mx-auto space-y-4"
      data-testid="animation-settings-page"
    >
      {/* Page Header & Persistence Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[#1B3654]">
        <div>
          <h1 className="text-lg font-semibold text-[#F5F8FC] tracking-tight">
            Pengaturan Presentasi &amp; Koreografi Animasi
          </h1>
          <p className="text-xs text-[#9BAFC2] mt-0.5">
            Atur tampilan layar pembuka (Welcome Slideshow), 3D Orbit Hadiah, animasi kotak undian, putaran nomor BIB, penguncian digit pemenang, serta efek khusus Grand Prize.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#0D243D] border border-[#1B3654] font-mono text-[11px] text-[#F5B942]"
            data-testid="fixed-three-cards-badge"
          >
            <Lock className="w-3 h-3 text-[#F5B942]" />
            <span>KARTU REEL: 3 (TERKUNCI)</span>
          </div>

          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
            onClick={handleResetDefaults}
            data-testid="reset-animation-defaults-btn"
          >
            Reset ke Default
          </Button>

          <Button
            variant="primary"
            size="sm"
            isLoading={isSaving}
            leftIcon={<Save className="w-3.5 h-3.5" />}
            onClick={handleSaveSettings}
            data-testid="save-animation-settings-btn"
          >
            {hasUnsavedChanges ? 'Simpan Pengaturan *' : 'Simpan Pengaturan'}
          </Button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-md border flex items-center gap-2 text-xs ${
            feedback.type === 'success'
              ? 'bg-[#007A53]/20 border-[#007A53]/50 text-[#6EE7B7]'
              : 'bg-red-500/10 border-red-500/40 text-red-200'
          }`}
          data-testid="animation-settings-feedback"
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#20B8A0] flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Template Presentation Setting (Khusus Orbit Nomor BIB & Penguncian Nomor) */}
      <section
        className="rounded-md bg-[#0D243D] border border-[#1B3654] p-3.5 space-y-3"
        data-testid="presentation-template-section"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#1B3654] pb-2.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                Template Presentation Setting · Door Prize &amp; Grand Prize
              </h2>
              <span
                className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold border ${
                  activePresentationTemplate === 'grand-prize'
                    ? 'bg-[#F5B942]/20 border-[#F5B942] text-[#FDE68A]'
                    : activePresentationTemplate === 'door-prize'
                    ? 'bg-[#20B8A0]/20 border-[#20B8A0] text-[#6EE7B7]'
                    : 'bg-[#091D35] border-[#1B3654] text-[#9BAFC2]'
                }`}
                data-testid="active-presentation-template-badge"
              >
                {activePresentationTemplate === 'grand-prize'
                  ? 'AKTIF: GRAND PRIZE'
                  : activePresentationTemplate === 'door-prize'
                  ? 'AKTIF: DOOR PRIZE'
                  : 'STATUS: KUSTOM'}
              </span>
            </div>
            <p className="text-[11px] text-[#9BAFC2] mt-0.5">
              Hanya mengatur parameter <strong className="text-[#F5F8FC]">Orbit Nomor BIB</strong> dan{' '}
              <strong className="text-[#F5F8FC]">Penguncian Nomor</strong> (Branding, Slideshow, Showcase Hadiah, Kotak Undian, dan Grand Prize &amp; 4K tidak berubah).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {(['door-prize', 'grand-prize'] as PresentationTimingTemplateId[]).map((templateId) => {
            const tpl = PRESENTATION_TIMING_TEMPLATES[templateId];
            const isActive = activePresentationTemplate === templateId;
            const isGrand = templateId === 'grand-prize';
            const tplSched = resolveDrawSchedule(
              applyPresentationTimingTemplate(draft, templateId),
              PREVIEW_DUMMY_WINNER.bibNumber.length,
              isGrand
            );

            return (
              <div
                key={templateId}
                data-testid={`presentation-template-card-${templateId}`}
                className={`rounded-md border p-3 transition-colors flex flex-col justify-between gap-2.5 ${
                  isActive
                    ? isGrand
                      ? 'bg-[#F5B942]/10 border-[#F5B942]'
                      : 'bg-[#20B8A0]/10 border-[#20B8A0]'
                    : 'bg-[#091D35] border-[#1B3654]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {isGrand ? (
                        <Trophy className="w-4 h-4 text-[#F5B942]" />
                      ) : (
                        <Gift className="w-4 h-4 text-[#20B8A0]" />
                      )}
                      <span className="text-xs font-bold text-white">{tpl.label}</span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold border ${
                        isGrand
                          ? 'bg-[#F5B942]/15 border-[#F5B942]/45 text-[#FDE68A]'
                          : 'bg-[#005BAC]/25 border-[#20B8A0]/45 text-[#6EE7B7]'
                      }`}
                    >
                      {tpl.badge}
                    </span>
                  </div>

                  <p className="text-[11px] text-[#9BAFC2]">{tpl.description}</p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 font-mono text-[10px]">
                    <div className="px-2 py-1.5 rounded bg-[#071B32] border border-[#1B3654]/80 text-[#cbd5e1]">
                      <div className="text-[#7dd3fc] font-semibold mb-0.5">ORBIT NOMOR BIB</div>
                      <div>
                        {tpl.settings.orbitDuration}s orbit · {tpl.settings.orbitSpeed}% speed ·{' '}
                        {tpl.settings.bibCardDensity} kartu · {tpl.settings.convergenceDuration}s serap
                      </div>
                    </div>
                    <div className="px-2 py-1.5 rounded bg-[#071B32] border border-[#1B3654]/80 text-[#cbd5e1]">
                      <div className="text-[#fcd34d] font-semibold mb-0.5">PENGUNCIAN NOMOR</div>
                      <div>
                        {Math.round(tpl.settings.digitSpinDuration * 1000)}ms/digit ·{' '}
                        {tpl.settings.digitLockDuration}s kunci · {tpl.settings.finalWinnerHoldDuration}s tahan
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#1B3654]/70">
                  <span className="font-mono text-[10px] text-[#9BAFC2]">
                    Orbit + Penguncian (6 digit):{' '}
                    <strong className="text-white">
                      {(
                        tplSched.orbitSec +
                        tplSched.convergenceSec +
                        tplSched.digitRevealTotalSec
                      ).toFixed(1)}
                      s
                    </strong>
                  </span>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleSelectPresentationTemplate(templateId, false)}
                      data-testid={`apply-template-${templateId}-btn`}
                    >
                      {isActive ? 'Terapkan Ulang' : 'Terapkan'}
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      isLoading={isSaving}
                      onClick={() => handleSelectPresentationTemplate(templateId, true)}
                      data-testid={`apply-save-template-${templateId}-btn`}
                    >
                      Terapkan &amp; Simpan
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Compact Section Tabs */}
      <Tabs<SettingsTab>
        activeId={activeTab}
        onChange={setActiveTab}
        items={[
          { id: 'branding', label: 'Branding & Teks' },
          { id: 'slideshow', label: 'Slideshow Pembuka' },
          { id: 'prize-showcase', label: 'Showcase Hadiah' },
          { id: 'gift-box', label: 'Kotak Undian' },
          { id: 'bib-orbit', label: 'Orbit Nomor BIB' },
          { id: 'number-reveal', label: 'Penguncian Nomor' },
          { id: 'grand-prize', label: 'Grand Prize & 4K' },
        ]}
      />

      {/* Main 12-Column Engineering Workspace: Left Controls (7 cols) + Right Live Preview Bench (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: Active Parameter Tab */}
        <div className="xl:col-span-7 space-y-4">
          {activeTab === 'branding' && (
          <>
          {/* 0. PENGATURAN PRESENTASI → DESKRIPSI LAYAR PEMBUKA */}
          <section
            className="rounded-md bg-[#0D243D] border border-[#1B3654] p-4 space-y-3.5"
            data-testid="stage-branding-section"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1B3654] pb-3">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-[#f5b942]" />
                <div>
                  <div className="font-mono text-[10px] tracking-[0.2em] uppercase text-[#f5b942] font-semibold">
                    PENGATURAN PRESENTASI → DESKRIPSI LAYAR PEMBUKA
                  </div>
                  <h2 className="text-sm font-bold text-white">
                    Teks Deskripsi Layar Pembuka (Welcome Screen)
                  </h2>
                  <p className="text-[11px] text-[#7c90a8]">
                    Kegunaan: Mengatur kalimat sambutan atau slogan yang tampil di bawah logo judul utama pada Halaman 1 (Brand Welcome) dan Halaman 2 (3D Orbital Showcase). Logo &amp; judul utama acara bersifat tetap.
                  </p>
                </div>
              </div>
            </div>

            {/* Description & Visibility Toggle */}
            <div className="p-3.5 rounded-md bg-[#091D35] border border-[#1B3654] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label
                    htmlFor="branding-tagline"
                    className="text-xs font-semibold text-white block"
                  >
                    Teks Deskripsi / Tagline Proyektor
                  </label>
                  <span className="text-[11px] text-[#7c90a8]">
                    Tampil di bawah gambar judul utama pada Halaman 1 &amp; Halaman 2 ({draft.tagline.length}/180 karakter, tekan Enter untuk baris baru). Matikan tombol di kanan jika ingin menyembunyikan teks ini.
                  </span>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.showTagline}
                  onClick={() => {
                    updateField('showTagline', !draft.showTagline);
                    if (previewScene !== 'WELCOME') {
                      setPreviewScene('WELCOME');
                    }
                  }}
                  data-testid="branding-show-tagline-toggle"
                  className={`px-3 py-1 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer ${
                    draft.showTagline
                      ? 'bg-[#10A97D]/20 border-[#10A97D] text-[#6ee7b7]'
                      : 'bg-[#152236] border-[#263852] text-[#94a3b8]'
                  }`}
                >
                  Deskripsi: {draft.showTagline ? 'TAMPIL' : 'TERSEMBUNYI'}
                </button>
              </div>

              <textarea
                id="branding-tagline"
                rows={2}
                maxLength={180}
                placeholder="Every runner has a chance. Official BCA × CitraLand Marathon Draw."
                value={draft.tagline}
                onChange={(e) => {
                  updateField('tagline', e.target.value);
                  if (previewScene !== 'WELCOME') {
                    setPreviewScene('WELCOME');
                  }
                }}
                data-testid="branding-tagline-input"
                className="w-full py-2 px-3 rounded-md bg-[#0d1829] border border-[#253a59] text-xs text-white focus:outline-none focus:border-[#0068B5] resize-none"
              />
            </div>

            {/* Description Section Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Eye className="w-3.5 h-3.5" />}
                onClick={handlePreviewSlideshowBrandWelcome}
                data-testid="preview-branding-btn"
              >
                Pratinjau di Layar
              </Button>

              <div className="flex items-center gap-2.5">
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  onClick={handleResetBrandingDefaults}
                  data-testid="reset-branding-defaults-btn"
                >
                  Reset ke Default
                </Button>

                <Button
                  variant="primary"
                  size="sm"
                  isLoading={isSaving}
                  leftIcon={<Save className="w-3.5 h-3.5" />}
                  onClick={handleSaveSettings}
                  data-testid="save-branding-settings-btn"
                >
                  Simpan Perubahan
                </Button>
              </div>
            </div>
          </section>
          </>
          )}

          {activeTab === 'slideshow' && (
          <>
          {/* 0B. PENGATURAN PRESENTASI → SLIDESHOW LAYAR PEMBUKA */}
          <section
            className="rounded-md bg-[#0D243D] border border-[#1B3654] p-4 space-y-3.5"
            data-testid="welcome-slideshow-section"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1B3654] pb-3">
              <div className="flex items-center gap-2.5">
                <Layers className="w-4 h-4 text-[#25c6c0]" />
                <div>
                  <div className="font-mono text-[10px] tracking-[0.2em] uppercase text-[#25c6c0] font-semibold">
                    PENGATURAN PRESENTASI → SLIDESHOW PEMBUKA
                  </div>
                  <h2 className="text-sm font-bold text-white">
                    Slideshow Otomatis Layar Proyektor (Saat Standby / Sebelum Undian)
                  </h2>
                  <p className="text-[11px] text-[#7c90a8]">
                    Kegunaan: Mengatur pergantian slide otomatis pada layar proyektor ketika tidak sedang mengundi — bergantian antara Halaman 1 (Brand Welcome), Halaman 2 (3D Orbital Showcase Hadiah), dan Halaman 3 (Daftar Pemenang).
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 flex-shrink-0">
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.slideshowEnabled}
                  onClick={() => updateField('slideshowEnabled', !draft.slideshowEnabled)}
                  data-testid="toggle-slideshowEnabled"
                  className={`px-3 py-1 rounded text-[11px] font-mono font-semibold border transition-colors cursor-pointer ${
                    draft.slideshowEnabled
                      ? 'bg-[#10A97D]/20 border-[#10A97D] text-[#6ee7b7]'
                      : 'bg-[#152236] border-[#263852] text-[#94a3b8]'
                  }`}
                >
                  Slideshow: {draft.slideshowEnabled ? 'AKTIF' : 'NONAKTIF'}
                </button>
              </div>
            </div>

            {/* Individual Slide Toggles & Ordering */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div className="p-3.5 rounded-md bg-[#091D35] border border-[#1B3654] space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-white">Pilihan Halaman Slide Aktif</div>
                    <div className="text-[11px] text-[#7c90a8]">
                      Pilih halaman mana saja yang ikut diputar otomatis saat layar proyektor dalam mode Standby.
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      updateField('slideshowEnableBrandWelcome', !draft.slideshowEnableBrandWelcome)
                    }
                    data-testid="toggle-slideshowEnableBrandWelcome"
                    className={`py-2 px-3 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      draft.slideshowEnableBrandWelcome
                        ? 'bg-[#f5b942]/20 border-[#f5b942] text-white'
                        : 'bg-[#071B32] border-[#1B3654] text-[#64748b]'
                    }`}
                  >
                    <span>Hal 1 · Brand Welcome (Judul Acara)</span>
                    <span>{draft.slideshowEnableBrandWelcome ? 'AKTIF' : 'MATI'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      updateField(
                        'slideshowEnableOrbitalShowcase',
                        !draft.slideshowEnableOrbitalShowcase
                      )
                    }
                    data-testid="toggle-slideshowEnableOrbitalShowcase"
                    className={`py-2 px-3 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      draft.slideshowEnableOrbitalShowcase
                        ? 'bg-[#10A97D]/25 border-[#10A97D] text-white'
                        : 'bg-[#071B32] border-[#1B3654] text-[#64748b]'
                    }`}
                  >
                    <span>Hal 2 · 3D Orbital Showcase Hadiah</span>
                    <span>{draft.slideshowEnableOrbitalShowcase ? 'AKTIF' : 'MATI'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      updateField('slideshowEnableOverview', !draft.slideshowEnableOverview)
                    }
                    data-testid="toggle-slideshowEnableOverview"
                    className={`py-2 px-3 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      draft.slideshowEnableOverview
                        ? 'bg-[#005BAC]/30 border-[#20B8A0] text-white'
                        : 'bg-[#071B32] border-[#1B3654] text-[#64748b]'
                    }`}
                  >
                    <span>Hal 3 · Daftar Pemenang &amp; Hasil Undian</span>
                    <span>{draft.slideshowEnableOverview ? 'AKTIF' : 'MATI'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => updateField('slideshowEnablePage2', !draft.slideshowEnablePage2)}
                    data-testid="toggle-slideshowEnablePage2"
                    className={`py-2 px-3 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      draft.slideshowEnablePage2
                        ? 'bg-[#25c6c0]/25 border-[#25c6c0] text-white'
                        : 'bg-[#071B32] border-[#1B3654] text-[#64748b]'
                    }`}
                  >
                    <span>Opsional · Today&apos;s Prizes (Full Orbit)</span>
                    <span>{draft.slideshowEnablePage2 ? 'AKTIF' : 'MATI'}</span>
                  </button>
                </div>
              </div>

              {/* Page Ordering Selector */}
              <div className="p-3.5 rounded-md bg-[#091D35] border border-[#1B3654] space-y-2.5">
                <div>
                  <div className="text-xs font-semibold text-white">Urutan Tayang Halaman</div>
                  <div className="text-[11px] text-[#7c90a8]">
                    Kegunaan: Menentukan urutan perpindahan slide secara berulang di layar proyektor saat Standby.
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {(
                    [
                      { id: 'brand-welcome-orbital', label: 'Brand H1 → Orbital H2 → Pemenang H3' },
                      { id: 'overview-brand-orbital', label: 'Pemenang H3 → Brand H1 → Orbital H2' },
                      { id: 'brand-overview-orbital', label: 'Brand H1 → Pemenang H3 → Orbital H2' },
                      { id: 'prizes-brand-welcome', label: "Today's Prizes → Brand → Orbital → Pemenang" },
                    ] as { id: SlideshowPageOrder; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateField('slideshowPageOrder', opt.id)}
                      data-testid={`page-order-${opt.id}`}
                      className={`py-2 px-2 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer ${
                        draft.slideshowPageOrder === opt.id
                          ? 'bg-[#005BAC] border-[#20B8A0] text-white'
                          : 'bg-[#071B32] border-[#1B3654] text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Durations: Brand Welcome, Orbital Prize Showcase, Prize & Winner Overview & Today's Prizes */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <SliderControl
                label="Durasi Brand Welcome (HAL 1)"
                description="Lama layar judul utama acara tampil sebelum berganti ke slide berikutnya (10–20 detik)"
                value={draft.slideshowBrandWelcomeDuration}
                min={b.slideshowBrandWelcomeDuration.min}
                max={b.slideshowBrandWelcomeDuration.max}
                step={b.slideshowBrandWelcomeDuration.step}
                unit="s"
                onChange={(v) => updateField('slideshowBrandWelcomeDuration', v)}
                testId="setting-slideshowBrandWelcomeDuration"
              />

              <SliderControl
                label="Durasi 3D Orbital Showcase (HAL 2)"
                description="Lama pameran 3D orbit hadiah tampil sebelum berpindah ke slide berikutnya (10–20 detik)"
                value={draft.slideshowOrbitalShowcaseDuration}
                min={b.slideshowOrbitalShowcaseDuration.min}
                max={b.slideshowOrbitalShowcaseDuration.max}
                step={b.slideshowOrbitalShowcaseDuration.step}
                unit="s"
                onChange={(v) => updateField('slideshowOrbitalShowcaseDuration', v)}
                testId="setting-slideshowOrbitalShowcaseDuration"
              />

              <SliderControl
                label="Durasi Daftar Pemenang (HAL 3)"
                description="Lama halaman Daftar Pemenang & Hasil Undian tampil di proyektor (8–60 detik)"
                value={draft.slideshowOverviewDuration}
                min={b.slideshowOverviewDuration.min}
                max={b.slideshowOverviewDuration.max}
                step={b.slideshowOverviewDuration.step}
                unit="s"
                onChange={(v) => updateField('slideshowOverviewDuration', v)}
                testId="setting-slideshowOverviewDuration"
              />

              <SliderControl
                label="Interval Ganti Halaman Tabel Pemenang"
                description="Jeda waktu pergantian halaman otomatis di dalam tabel Daftar Pemenang jika pemenang melebihi 1 halaman (4–20 detik)"
                value={draft.slideshowOverviewTablePageDuration}
                min={b.slideshowOverviewTablePageDuration.min}
                max={b.slideshowOverviewTablePageDuration.max}
                step={b.slideshowOverviewTablePageDuration.step}
                unit="s"
                onChange={(v) => updateField('slideshowOverviewTablePageDuration', v)}
                testId="setting-slideshowOverviewTablePageDuration"
              />

              <SliderControl
                label="Durasi Today's Prizes (Opsional)"
                description="Lama layar pameran Today's Prizes layar penuh tampil jika slide opsional ini diaktifkan (10–20 detik)"
                value={draft.slideshowPage2Duration}
                min={b.slideshowPage2Duration.min}
                max={b.slideshowPage2Duration.max}
                step={b.slideshowPage2Duration.step}
                unit="s"
                onChange={(v) => updateField('slideshowPage2Duration', v)}
                testId="setting-slideshowPage2Duration"
              />
            </div>

            {/* Transition Style Selector & Transition Duration */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div className="p-3.5 rounded-md bg-[#091D35] border border-[#1B3654] space-y-2.5">
                <div>
                  <div className="text-xs font-semibold text-white">Gaya Transisi Antar Slide</div>
                  <div className="text-[11px] text-[#7c90a8]">
                    Kegunaan: Efek animasi perpindahan saat berganti antar halaman slideshow (Memudar, Geser, atau Perbesar).
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {(
                    [
                      { id: 'fade', label: 'Fade (Pudar)' },
                      { id: 'slide', label: 'Slide (Geser)' },
                      { id: 'zoom', label: 'Zoom' },
                    ] as { id: SlideshowTransitionStyle; label: string }[]
                  ).map((style) => (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => updateField('slideshowTransitionStyle', style.id)}
                      data-testid={`transition-style-${style.id}`}
                      className={`py-2 px-2 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer ${
                        draft.slideshowTransitionStyle === style.id
                          ? 'bg-[#25c6c0]/25 border-[#25c6c0] text-white'
                          : 'bg-[#071B32] border-[#1B3654] text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      {style.label}
                    </button>
                  ))}
                </div>
              </div>

              <SliderControl
                label="Durasi Transisi Slide"
                description="Lama animasi perpindahan antar slide — makin besar makin halus & pelan (0.4–3.0 detik)"
                value={draft.slideshowTransitionDuration}
                min={b.slideshowTransitionDuration.min}
                max={b.slideshowTransitionDuration.max}
                step={b.slideshowTransitionDuration.step}
                unit="s"
                onChange={(v) => updateField('slideshowTransitionDuration', v)}
                testId="setting-slideshowTransitionDuration"
              />
            </div>

            {/* Quick Slide Switch / Preview Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Eye className="w-3.5 h-3.5 text-[#f5b942]" />}
                  onClick={handlePreviewSlideshowBrandWelcome}
                  data-testid="preview-slide-brand-welcome-btn"
                >
                  Pratinjau Brand Welcome (HAL 1)
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Eye className="w-3.5 h-3.5 text-[#10A97D]" />}
                  onClick={handlePreviewSlideshowOrbitalShowcase}
                  data-testid="preview-slide-orbital-showcase-btn"
                >
                  Pratinjau Orbital Showcase (HAL 2)
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Eye className="w-3.5 h-3.5 text-[#f5b942]" />}
                  onClick={handlePreviewSlideshowOverview}
                  data-testid="preview-slide-overview-btn"
                >
                  Pratinjau Daftar Pemenang (HAL 3)
                </Button>

                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Monitor className="w-3.5 h-3.5" />}
                  onClick={handleOpenOverviewOnProjector}
                  data-testid="open-overview-on-projector-btn"
                >
                  Tampilkan Pemenang di Proyektor
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Eye className="w-3.5 h-3.5 text-[#25c6c0]" />}
                  onClick={handlePreviewSlideshowPage2}
                  data-testid="preview-slide-page2-btn"
                >
                  Pratinjau Today&apos;s Prizes
                </Button>
              </div>

              <Button
                variant="primary"
                size="sm"
                isLoading={isSaving}
                leftIcon={<Save className="w-3.5 h-3.5" />}
                onClick={handleSaveSettings}
                data-testid="save-slideshow-settings-btn"
              >
                Simpan Perubahan
              </Button>
            </div>
          </section>
          </>
          )}

          {activeTab === 'bib-orbit' && (
          <>
          {/* 1. PENGATURAN ORBIT & PENYERAPAN NOMOR BIB */}
          <section className="rounded-md bg-[#0D243D] border border-[#1B3654] p-4 space-y-3.5">
            <div className="flex items-center justify-between border-b border-[#1B3654] pb-3">
              <div className="flex items-center gap-2.5">
                <Orbit className="w-4 h-4 text-[#0068B5]" />
                <div>
                  <h2 className="text-sm font-bold text-white">1. Pengaturan Orbit &amp; Penyerapan Kartu BIB</h2>
                  <p className="text-[11px] text-[#7c90a8]">
                    Kegunaan (Adegan 01 &amp; 02): Mengatur animasi kartu-kartu nomor BIB peserta yang berputar mengelilingi kotak undian lalu tersedot masuk ke dalam kotak saat pengundian dimulai.
                  </p>
                </div>
              </div>
              <span className="font-mono text-[11px] px-2.5 py-1 rounded bg-[#10233a] text-[#7dd3fc] border border-[#1e3a5f]">
                Total Orbit + Serap: {(schedule.orbitSec + schedule.convergenceSec).toFixed(1)}s
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <SliderControl
                label="Durasi Orbit Nomor BIB"
                description="Lama kartu nomor BIB berputar mengelilingi kotak undian sebelum mulai tersedot masuk"
                value={draft.orbitDuration}
                min={b.orbitDuration.min}
                max={b.orbitDuration.max}
                step={b.orbitDuration.step}
                unit="s"
                onChange={(v) => updateField('orbitDuration', v)}
                testId="setting-orbitDuration"
              />
              <SliderControl
                label="Kecepatan Putaran Orbit BIB"
                description="Pengali kecepatan putar kartu BIB mengelilingi kotak (makin besar = putaran makin cepat & dramatis)"
                value={draft.orbitSpeed}
                min={b.orbitSpeed.min}
                max={b.orbitSpeed.max}
                step={b.orbitSpeed.step}
                unit="%"
                onChange={(v) => updateField('orbitSpeed', v)}
                testId="setting-orbitSpeed"
              />
              <SliderControl
                label="Radius Lintasan Orbit"
                description="Lebar jarak lintasan putaran kartu BIB dari titik tengah kotak undian di layar"
                value={draft.orbitRadius}
                min={b.orbitRadius.min}
                max={b.orbitRadius.max}
                step={b.orbitRadius.step}
                unit="px"
                onChange={(v) => updateField('orbitRadius', v)}
                testId="setting-orbitRadius"
              />
              <SliderControl
                label="Jumlah Kartu BIB di Orbit"
                description="Total kartu nomor BIB peserta yang melayang bersamaan saat pengundian berjalan"
                value={draft.bibCardDensity}
                min={b.bibCardDensity.min}
                max={b.bibCardDensity.max}
                step={b.bibCardDensity.step}
                unit="bibs"
                onChange={(v) => updateField('bibCardDensity', v)}
                testId="setting-bibCardDensity"
              />

              {/* Orbital Bib Density Presets (72 / 96 / 144 / 180 / 240) */}
              <div className="p-3.5 rounded-md bg-[#091D35] border border-[#1B3654] flex flex-col justify-between">
                <div>
                  <div className="text-xs font-semibold text-white">Preset Kepadatan Kartu BIB</div>
                  <div className="text-[11px] text-[#7c90a8]">
                    Pilihan cepat jumlah kartu peserta yang berputar di ruang 3D. Pilih 72–96 jika laptop proyektor berspesifikasi ringan agar animasi tetap mulus.
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-5 gap-1.5">
                  {[
                    { id: 'performance', label: '72 (Ringan)', count: 72 },
                    { id: 'balanced', label: '96 (Seimbang)', count: 96 },
                    { id: 'high', label: '144 (Ramai)', count: 144 },
                    { id: 'ultra', label: '180 (Ultra)', count: 180 },
                    { id: 'maximum', label: '240 (Maks)', count: 240 },
                  ].map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        updateField('orbitalBibDensity', preset.id as any);
                        updateField('bibCardDensity', preset.count);
                      }}
                      data-testid={`density-preset-${preset.id}`}
                      className={`py-1.5 px-2 rounded text-[11px] font-mono font-semibold border transition-colors ${
                        draft.bibCardDensity === preset.count
                          ? 'bg-[#005BAC] border-[#20B8A0] text-white'
                          : 'bg-[#071B32] border-[#1B3654] text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <SliderControl
                label="Durasi Penyerapan ke Kotak"
                description="Lama animasi spiral saat seluruh kartu nomor BIB tersedot masuk ke dalam kotak undian"
                value={draft.convergenceDuration}
                min={b.convergenceDuration.min}
                max={b.convergenceDuration.max}
                step={b.convergenceDuration.step}
                unit="s"
                onChange={(v) => updateField('convergenceDuration', v)}
                testId="setting-convergenceDuration"
              />

              {/* Orbit Direction Selector */}
              <div className="p-3.5 rounded-md bg-[#091D35] border border-[#1B3654] flex flex-col justify-between">
                <div>
                  <div className="text-xs font-semibold text-white">Arah Putaran Orbit</div>
                  <div className="text-[11px] text-[#7c90a8]">
                    Kegunaan: Menentukan arah putaran kartu nomor BIB mengelilingi kotak undian.
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'clockwise', label: 'Searah Jarum Jam' },
                      { id: 'counterclockwise', label: 'Berlawanan Jarum Jam' },
                    ] as { id: OrbitDirection; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateField('orbitDirection', opt.id)}
                      data-testid={`orbit-direction-${opt.id}`}
                      className={`py-2 px-2.5 rounded text-xs font-mono font-semibold border transition-colors ${
                        draft.orbitDirection === opt.id
                          ? 'bg-[#005BAC] border-[#20B8A0] text-white'
                          : 'bg-[#071B32] border-[#1B3654] text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
          </>
          )}

          {activeTab === 'gift-box' && (
          <>
          {/* 2. PENGATURAN KOTAK UNDIAN BCA */}
          <section className="rounded-md bg-[#0D243D] border border-[#1B3654] p-4 space-y-3.5">
            <div className="flex items-center justify-between border-b border-[#1B3654] pb-3">
              <div className="flex items-center gap-2.5">
                <Box className="w-4 h-4 text-[#10A97D]" />
                <div>
                  <h2 className="text-sm font-bold text-white">2. Animasi Kotak Undian BCA (Tutup, Getaran &amp; Ledakan Cahaya)</h2>
                  <p className="text-[11px] text-[#7c90a8]">
                    Kegunaan (Adegan 03): Mengatur berapa lama kartu hadiah tampil di awal, lalu kotak menutup, bergetar dengan cahaya emas dari celah tutup, hingga tutup kotak terbuka melepaskan sinar.
                  </p>
                </div>
              </div>
              <span className="font-mono text-[11px] text-[#94a3b8]">
                Buka Kotak: {draft.boxOpeningDuration.toFixed(1)}s
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <SliderControl
                label="Durasi Preview Kartu Hadiah"
                description="Lama kartu foto hadiah ditampilkan di tengah layar sebelum kotak undian muncul (atur 0s untuk langsung ke kotak undian)"
                value={draft.prizePreviewHoldDuration ?? 5.0}
                min={b.prizePreviewHoldDuration.min}
                max={b.prizePreviewHoldDuration.max}
                step={b.prizePreviewHoldDuration.step}
                unit="s"
                onChange={(v) => updateField('prizePreviewHoldDuration', v)}
                testId="setting-prizePreviewHoldDuration"
              />
              <SliderControl
                label="Durasi Getaran Kotak"
                description="Lama kotak undian bergetar semakin kencang setelah nomor BIB masuk sebelum tutup kotak terbuka"
                value={draft.boxShakeDuration}
                min={b.boxShakeDuration.min}
                max={b.boxShakeDuration.max}
                step={b.boxShakeDuration.step}
                unit="s"
                onChange={(v) => updateField('boxShakeDuration', v)}
                testId="setting-boxShakeDuration"
              />
              <SliderControl
                label="Intensitas Getaran Kotak"
                description="Kuat atau lembutnya guncangan kotak, pita emas, dan tutup kotak saat menahan energi undian"
                value={draft.boxShakeIntensity}
                min={b.boxShakeIntensity.min}
                max={b.boxShakeIntensity.max}
                step={b.boxShakeIntensity.step}
                unit="%"
                onChange={(v) => updateField('boxShakeIntensity', v)}
                testId="setting-boxShakeIntensity"
              />
              <SliderControl
                label="Durasi Pembukaan Tutup Kotak"
                description="Lama animasi tutup kotak terangkat ke atas disertai pancaran sinar dari dalam kotak"
                value={draft.boxOpeningDuration}
                min={b.boxOpeningDuration.min}
                max={b.boxOpeningDuration.max}
                step={b.boxOpeningDuration.step}
                unit="s"
                onChange={(v) => updateField('boxOpeningDuration', v)}
                testId="setting-boxOpeningDuration"
              />
              <SliderControl
                label="Intensitas Cahaya Kotak"
                description="Tingkat terang cahaya emas yang memancar dari celah tutup dan rongga dalam kotak saat terbuka"
                value={draft.boxLightIntensity}
                min={b.boxLightIntensity.min}
                max={b.boxLightIntensity.max}
                step={b.boxLightIntensity.step}
                unit="%"
                onChange={(v) => updateField('boxLightIntensity', v)}
                testId="setting-boxLightIntensity"
              />
            </div>
          </section>
          </>
          )}

          {activeTab === 'number-reveal' && (
          <>
          {/* 3. PENGATURAN REEL 3-KARTU VERTIKAL */}
          <section className="rounded-md bg-[#0D243D] border border-[#1B3654] p-4 space-y-3.5">
            <div className="flex items-center justify-between border-b border-[#1B3654] pb-3">
              <div className="flex items-center gap-2.5">
                <Layers className="w-4 h-4 text-[#25c6c0]" />
                <div>
                  <h2 className="text-sm font-bold text-white">3. Pengaturan Reel 3-Kartu Vertikal</h2>
                  <p className="text-[11px] text-[#7c90a8]">
                    Kegunaan (Adegan 04): Mengatur guliran vertikal bergaya mesin slot dengan tepat 3 kartu terlihat (Atas: Sebelumnya, Tengah: Aktif, Bawah: Berikutnya) saat mencari kandidat pemenang.
                  </p>
                </div>
              </div>
              <span className="font-mono text-[11px] px-2.5 py-1 rounded bg-[#10233a] text-[#6ee7b7] border border-[#1e3a5f]">
                Kartu Tampil: {draft.visibleCards} (Terkunci)
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <SliderControl
                label="Durasi Putaran Reel"
                description="Lama guliran vertikal 3 kartu nomor BIB berjalan sebelum mulai berhenti pada kartu kandidat"
                value={draft.reelSpinDuration}
                min={b.reelSpinDuration.min}
                max={b.reelSpinDuration.max}
                step={b.reelSpinDuration.step}
                unit="s"
                onChange={(v) => updateField('reelSpinDuration', v)}
                testId="setting-reelSpinDuration"
              />
              <SliderControl
                label="Kecepatan Guliran Reel"
                description="Kecepatan puncak pergerakan guliran vertikal kartu nomor BIB (makin besar makin cepat meluncur)"
                value={draft.reelSpeed}
                min={b.reelSpeed.min}
                max={b.reelSpeed.max}
                step={b.reelSpeed.step}
                unit="px/s"
                onChange={(v) => updateField('reelSpeed', v)}
                testId="setting-reelSpeed"
              />
              <SliderControl
                label="Durasi Akselerasi Reel"
                description="Waktu percepatan awal yang halus dari kondisi diam hingga mencapai kecepatan puncak"
                value={draft.reelAcceleration}
                min={b.reelAcceleration.min}
                max={b.reelAcceleration.max}
                step={b.reelAcceleration.step}
                unit="s"
                onChange={(v) => updateField('reelAcceleration', v)}
                testId="setting-reelAcceleration"
              />
              <SliderControl
                label="Durasi Perlambatan Reel"
                description="Lama pengereman bertahap agar kartu pemenang berhenti mulus tepat di slot tengah"
                value={draft.reelDeceleration}
                min={b.reelDeceleration.min}
                max={b.reelDeceleration.max}
                step={b.reelDeceleration.step}
                unit="s"
                onChange={(v) => updateField('reelDeceleration', v)}
                testId="setting-reelDeceleration"
              />
              <SliderControl
                label="Tinggi Kartu pada Reel"
                description="Ukuran tinggi (px) setiap kartu nomor BIB di dalam jendela guliran 3 kartu"
                value={draft.reelCardHeight}
                min={b.reelCardHeight.min}
                max={b.reelCardHeight.max}
                step={b.reelCardHeight.step}
                unit="px"
                onChange={(v) => updateField('reelCardHeight', v)}
                testId="setting-reelCardHeight"
              />
              <SliderControl
                label="Durasi Transisi Kartu"
                description="Lama animasi masuknya jendela reel serta memudarnya kartu atas & bawah saat memasuki tahap kunci digit"
                value={draft.cardTransitionDuration}
                min={b.cardTransitionDuration.min}
                max={b.cardTransitionDuration.max}
                step={b.cardTransitionDuration.step}
                unit="s"
                onChange={(v) => updateField('cardTransitionDuration', v)}
                testId="setting-cardTransitionDuration"
              />

              {/* Read-Only Enforced 3-Card Rule Banner */}
              <div className="md:col-span-2 p-3.5 rounded-lg bg-[#09121e] border border-[#1f3452] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#f5b942]" />
                    <span>Kebijakan 3 Kartu Tampil (Terkunci Sistem)</span>
                  </div>
                  <div className="text-[11px] text-[#7c90a8]">
                    Jumlah kartu vertikal selalu terkunci pada 3 slot agar mudah dibaca penonton: ATAS (Sebelumnya), TENGAH (Aktif), BAWAH (Berikutnya).
                  </div>
                </div>
                <span className="font-mono text-xs font-bold px-3 py-1.5 rounded bg-[#102036] text-[#fcd34d] border border-[#f5b942]/40">
                  TEPAT 3 KARTU TAMPIL
                </span>
              </div>
            </div>
          </section>

          {/* 4. PENGATURAN PENGUNCIAN DIGIT SATU PER SATU */}
          <section className="rounded-md bg-[#0D243D] border border-[#1B3654] p-4 space-y-3.5">
            <div className="flex items-center justify-between border-b border-[#1B3654] pb-3">
              <div className="flex items-center gap-2.5">
                <Hash className="w-4 h-4 text-[#f5b942]" />
                <div>
                  <h2 className="text-sm font-bold text-white">4. Penguncian Digit Nomor BIB Satu Per Satu</h2>
                  <p className="text-[11px] text-[#7c90a8]">
                    Kegunaan (Adegan 05): Mengatur animasi odometer angka yang berputar lalu terkunci satu per satu di Kartu Aktif Tengah untuk membangun ketegangan (contoh: 0→0→0→9→6→9).
                  </p>
                </div>
              </div>
              <span className="font-mono text-[11px] text-[#fcd34d]">
                Total Kunci 6 Digit: {schedule.digitRevealTotalSec.toFixed(2)}s
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <SliderControl
                label="Jeda Antar Penguncian Digit"
                description="Selang waktu (ms) antara satu digit yang terkunci dengan digit berikutnya"
                value={draft.digitRevealInterval}
                min={b.digitRevealInterval.min}
                max={b.digitRevealInterval.max}
                step={b.digitRevealInterval.step}
                unit="ms"
                onChange={(v) => updateField('digitRevealInterval', v)}
                testId="setting-digitRevealInterval"
              />
              <SliderControl
                label="Durasi Putaran Per Digit (ms)"
                description="Lama setiap digit berputar acak sebelum berhenti di angka pemenang (500 ms – 5000 ms, default 2000 ms)"
                value={Math.round(draft.digitSpinDuration * 1000)}
                min={500}
                max={5000}
                step={100}
                unit="ms"
                onChange={(v) => updateField('digitSpinDuration', Number((v / 1000).toFixed(2)))}
                testId="setting-digitSpinDuration"
              />
              <SliderControl
                label="Durasi Efek Kunci Digit"
                description="Lama efek hentakan/pantulan halus setiap kali satu digit berhasil terkunci di tempatnya"
                value={draft.digitLockDuration}
                min={b.digitLockDuration.min}
                max={b.digitLockDuration.max}
                step={b.digitLockDuration.step}
                unit="s"
                onChange={(v) => updateField('digitLockDuration', v)}
                testId="setting-digitLockDuration"
              />
              <SliderControl
                label="Durasi Tahan Pemenang Akhir"
                description="Lama jeda selebrasi setelah seluruh digit nomor BIB pemenang selesai terkunci penuh"
                value={draft.finalWinnerHoldDuration}
                min={b.finalWinnerHoldDuration.min}
                max={b.finalWinnerHoldDuration.max}
                step={b.finalWinnerHoldDuration.step}
                unit="s"
                onChange={(v) => updateField('finalWinnerHoldDuration', v)}
                testId="setting-finalWinnerHoldDuration"
              />

              {/* Digit Reveal Direction */}
              <div className="md:col-span-2 p-3.5 rounded-md bg-[#091D35] border border-[#1B3654] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-white">Arah Penguncian Digit</div>
                  <div className="text-[11px] text-[#7c90a8]">
                    Kegunaan: Menentukan urutan penguncian angka nomor BIB — dari digit paling kiri ke kanan, atau dari kanan ke kiri.
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {(
                    [
                      {
                        id: 'left-to-right',
                        label: 'Kiri ke Kanan',
                        icon: <ArrowRight className="w-3.5 h-3.5" />,
                      },
                      {
                        id: 'right-to-left',
                        label: 'Kanan ke Kiri',
                        icon: <ArrowLeft className="w-3.5 h-3.5" />,
                      },
                    ] as { id: DigitRevealDirection; label: string; icon: React.ReactNode }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateField('revealDirection', opt.id)}
                      data-testid={`reveal-direction-${opt.id}`}
                      className={`inline-flex items-center gap-1.5 py-2 px-3 rounded text-xs font-mono font-semibold border transition-colors ${
                        draft.revealDirection === opt.id
                          ? 'bg-[#005BAC] border-[#20B8A0] text-white'
                          : 'bg-[#071B32] border-[#1B3654] text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {opt.icon}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
          </>
          )}

          {activeTab === 'grand-prize' && (
          <>
          {/* 5. PENGUNGKAPAN PEMENANG AKHIR & PERFORMA 4K */}
          <section className="rounded-md bg-[#0D243D] border border-[#1B3654] p-4 space-y-3.5">
            <div className="flex items-center justify-between border-b border-[#1B3654] pb-3">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-[#38bdf8]" />
                <div>
                  <h2 className="text-sm font-bold text-white">5. Pengumuman Pemenang Akhir &amp; Kualitas Output 4K</h2>
                  <p className="text-[11px] text-[#7c90a8]">
                    Kegunaan (Adegan 06): Mengatur animasi pembesaran kartu pemenang, redup latar belakang, lampu sorot emas, partikel selebrasi, serta batas resolusi grafis (GPU) untuk proyektor 1080p hingga 4K.
                  </p>
                </div>
              </div>
              <span className="font-mono text-[11px] text-[#94a3b8]">
                Partikel Ledakan: {burstParticleCount}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <SliderControl
                label="Durasi Muncul Kartu Pemenang"
                description="Lama animasi pembesaran kartu nomor BIB menjadi kartu pemenang utama di tengah layar"
                value={draft.winnerCardEntranceDuration}
                min={b.winnerCardEntranceDuration.min}
                max={b.winnerCardEntranceDuration.max}
                step={b.winnerCardEntranceDuration.step}
                unit="s"
                onChange={(v) => updateField('winnerCardEntranceDuration', v)}
                testId="setting-winnerCardEntranceDuration"
              />
              <SliderControl
                label="Durasi Transisi Lampu Sorot"
                description="Lama latar belakang meredup sambil menyalakan lampu sorot emas dari atas ke kartu pemenang"
                value={draft.spotlightTransitionDuration}
                min={b.spotlightTransitionDuration.min}
                max={b.spotlightTransitionDuration.max}
                step={b.spotlightTransitionDuration.step}
                unit="s"
                onChange={(v) => updateField('spotlightTransitionDuration', v)}
                testId="setting-spotlightTransitionDuration"
              />
              <SliderControl
                label="Intensitas Partikel Emas"
                description="Kepadatan & tingkat kilauan partikel emas perayaan saat pemenang diumumkan"
                value={draft.goldParticleIntensity}
                min={b.goldParticleIntensity.min}
                max={b.goldParticleIntensity.max}
                step={b.goldParticleIntensity.step}
                unit="%"
                onChange={(v) => updateField('goldParticleIntensity', v)}
                testId="setting-goldParticleIntensity"
              />
              <SliderControl
                label="Durasi Kilau Perayaan"
                description="Lama efek kilauan cahaya emas bertahan di sekitar kartu pemenang"
                value={draft.celebrationDuration}
                min={b.celebrationDuration.min}
                max={b.celebrationDuration.max}
                step={b.celebrationDuration.step}
                unit="s"
                onChange={(v) => updateField('celebrationDuration', v)}
                testId="setting-celebrationDuration"
              />

              {/* Rendering Quality */}
              <div className="p-3.5 rounded-md bg-[#091D35] border border-[#1B3654] space-y-2.5">
                <div>
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Gauge className="w-3.5 h-3.5 text-[#38bdf8]" />
                    <span>Kualitas Render Grafis (1080p / 1440p / 4K)</span>
                  </div>
                  <div className="text-[11px] text-[#7c90a8]">
                    Kegunaan: Menentukan ketajaman kanvas animasi. Gunakan &quot;Performa&quot; jika PC proyektor terasa berat atau GPU standar.
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'performance', label: 'Performa (1080p)' },
                      { id: 'balanced', label: 'Seimbang (1440p)' },
                      { id: 'high', label: 'Tinggi (4K)' },
                    ] as { id: RenderingQuality; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateField('renderingQuality', opt.id)}
                      data-testid={`quality-${opt.id}`}
                      className={`py-2 px-2 rounded text-xs font-mono font-semibold border transition-colors ${
                        draft.renderingQuality === opt.id
                          ? 'bg-[#005BAC] border-[#20B8A0] text-white'
                          : 'bg-[#071B32] border-[#1B3654] text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Particle Density & Atmospheric Toggle */}
              <div className="p-3.5 rounded-md bg-[#091D35] border border-[#1B3654] space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-white">Kepadatan Partikel &amp; Debu Atmosfer</div>
                    <div className="text-[11px] text-[#7c90a8]">
                      Kegunaan: Mengatur banyaknya serpihan partikel selebrasi serta mengaktifkan/mematikan debu cahaya latar belakang.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draft.enableAtmosphericParticles}
                    onClick={() =>
                      updateField(
                        'enableAtmosphericParticles',
                        !draft.enableAtmosphericParticles
                      )
                    }
                    data-testid="toggle-atmosphericParticles"
                    className={`px-2.5 py-1 rounded text-[11px] font-mono font-semibold border transition-colors ${
                      draft.enableAtmosphericParticles
                        ? 'bg-[#10A97D]/20 border-[#10A97D] text-[#6ee7b7]'
                        : 'bg-[#152236] border-[#263852] text-[#94a3b8]'
                    }`}
                  >
                    Debu: {draft.enableAtmosphericParticles ? 'AKTIF' : 'MATI'}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'low', label: 'Rendah' },
                      { id: 'medium', label: 'Sedang' },
                      { id: 'high', label: 'Tinggi' },
                    ] as { id: ParticleDensityLevel; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateField('particleDensity', opt.id)}
                      data-testid={`density-${opt.id}`}
                      className={`py-2 px-2 rounded text-xs font-mono font-semibold border transition-colors ${
                        draft.particleDensity === opt.id
                          ? 'bg-[#10A97D]/25 border-[#10A97D] text-[#6ee7b7]'
                          : 'bg-[#071B32] border-[#1B3654] text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
          </>
          )}

          {activeTab === 'prize-showcase' && (
          <>
          {/* PRE-DRAW PRIZE PREVIEW DURATION */}
          <section className="rounded-md bg-[#0D243D] border border-[#1B3654] p-4 space-y-3.5">
            <div className="flex items-center justify-between border-b border-[#1B3654] pb-3">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-[#F5B942]" />
                <div>
                  <h2 className="text-sm font-bold text-white">
                    Tampilan Preview Hadiah Sebelum Undian
                  </h2>
                  <p className="text-[11px] text-[#7c90a8]">
                    Kegunaan: Mengatur berapa detik kartu foto hadiah ditampilkan di tengah layar agar MC &amp; penonton bisa melihat hadiah yang akan diundi sebelum kotak undian muncul (atur 0s untuk melewati preview).
                  </p>
                </div>
              </div>
              <span className="font-mono text-[11px] text-[#F5B942]">
                {(draft.prizePreviewHoldDuration ?? 5.0).toFixed(1)}s
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <SliderControl
                label="Durasi Tampil Preview Hadiah"
                description="Lama kartu foto hadiah bertahan di tengah layar sebelum undian dimulai (0–15 detik)"
                value={draft.prizePreviewHoldDuration ?? 5.0}
                min={b.prizePreviewHoldDuration.min}
                max={b.prizePreviewHoldDuration.max}
                step={b.prizePreviewHoldDuration.step}
                unit="s"
                onChange={(v) => updateField('prizePreviewHoldDuration', v)}
                testId="setting-prizePreviewHoldDuration-showcase"
              />
            </div>
          </section>

          {/* 6. LAYAR PEMBUKA — 3D ORBITAL SHOWCASE HADIAH */}
          <section className="rounded-md bg-[#0D243D] border border-[#1B3654] p-4 space-y-3.5">
            <div className="flex items-center justify-between border-b border-[#1B3654] pb-3">
              <div className="flex items-center gap-2.5">
                <Orbit className="w-4 h-4 text-[#20B8A0]" />
                <div>
                  <h2 className="text-sm font-bold text-white">
                    6. Layar Pembuka — Pameran 3D Orbit Hadiah (Orbital Showcase)
                  </h2>
                  <p className="text-[11px] text-[#7c90a8]">
                    Kegunaan: Mengatur kecepatan putar, lama jeda kartu di depan, ukuran kartu depan/belakang, serta dimensi oval 3D pada halaman 3D Orbital Prize Showcase.
                  </p>
                </div>
              </div>
              <span className="font-mono text-[11px] text-[#20B8A0]">
                Jeda Depan: {draft.prizeFrontHoldDuration.toFixed(2)}s
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <SliderControl
                label="Kecepatan Putaran Orbit Hadiah"
                description="Pengali kecepatan rotasi kartu-kartu hadiah di sepanjang lintasan oval 3D"
                value={draft.prizeOrbitSpeed}
                min={b.prizeOrbitSpeed.min}
                max={b.prizeOrbitSpeed.max}
                step={b.prizeOrbitSpeed.step}
                unit="%"
                onChange={(v) => updateField('prizeOrbitSpeed', v)}
                testId="setting-prizeOrbitSpeed"
              />
              <SliderControl
                label="Durasi Perpindahan Antar Kartu"
                description="Waktu dasar perpindahan dari satu kartu hadiah ke kartu hadiah berikutnya di posisi depan"
                value={draft.prizeOrbitTransitionDuration}
                min={b.prizeOrbitTransitionDuration.min}
                max={b.prizeOrbitTransitionDuration.max}
                step={b.prizeOrbitTransitionDuration.step}
                unit="s"
                onChange={(v) => updateField('prizeOrbitTransitionDuration', v)}
                testId="setting-prizeOrbitTransitionDuration"
              />
              <SliderControl
                label="Durasi Berhenti di Depan (Front Hold)"
                description="Berapa detik tiap kartu hadiah berhenti di posisi tengah depan agar penonton sempat membacanya (default 2s)"
                value={draft.prizeFrontHoldDuration}
                min={b.prizeFrontHoldDuration.min}
                max={b.prizeFrontHoldDuration.max}
                step={b.prizeFrontHoldDuration.step}
                unit="s"
                onChange={(v) => updateField('prizeFrontHoldDuration', v)}
                testId="setting-prizeFrontHoldDuration"
              />
              <SliderControl
                label="Skala Kartu Depan"
                description="Ukuran perbesaran kartu hadiah yang sedang disorot di bagian paling depan"
                value={draft.prizeFrontScale}
                min={b.prizeFrontScale.min}
                max={b.prizeFrontScale.max}
                step={b.prizeFrontScale.step}
                unit="x"
                onChange={(v) => updateField('prizeFrontScale', v)}
                testId="setting-prizeFrontScale"
              />
              <SliderControl
                label="Skala Kartu Belakang"
                description="Ukuran pengecilan kartu hadiah yang berada di sisi belakang lintasan agar efek 3D terasa dalam"
                value={draft.prizeBackScale}
                min={b.prizeBackScale.min}
                max={b.prizeBackScale.max}
                step={b.prizeBackScale.step}
                unit="x"
                onChange={(v) => updateField('prizeBackScale', v)}
                testId="setting-prizeBackScale"
              />
              <SliderControl
                label="Lebar Lintasan Oval 3D"
                description="Lebar bentangan horizontal cincin orbit kartu hadiah pada layar showcase"
                value={draft.prizeOrbitWidth}
                min={b.prizeOrbitWidth.min}
                max={b.prizeOrbitWidth.max}
                step={b.prizeOrbitWidth.step}
                unit="px"
                onChange={(v) => updateField('prizeOrbitWidth', v)}
                testId="setting-prizeOrbitWidth"
              />
              <SliderControl
                label="Tinggi / Kedalaman Lintasan Oval 3D"
                description="Kemiringan perspektif vertikal cincin orbit 3D (makin besar = lintasan tampak makin melengkung)"
                value={draft.prizeOrbitHeight}
                min={b.prizeOrbitHeight.min}
                max={b.prizeOrbitHeight.max}
                step={b.prizeOrbitHeight.step}
                unit="px"
                onChange={(v) => updateField('prizeOrbitHeight', v)}
                testId="setting-prizeOrbitHeight"
              />
            </div>
          </section>
          </>
          )}

          {activeTab === 'grand-prize' && (
          <>
          {/* 6A. PENGATURAN PENGALAMAN KHUSUS GRAND PRIZE */}
          <section
            className="rounded-xl bg-[#0D243D] border border-[#F5B942]/45 p-4 space-y-5"
            data-testid="grand-prize-experience-settings-section"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1B3654] pb-3.5">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-[#f5b942]" />
                <div>
                  <h2 className="text-sm font-bold text-white">
                    Pengaturan Pengalaman Khusus Grand Prize
                  </h2>
                  <p className="text-[11px] text-[#7c90a8]">
                    Kegunaan: Tema visual emas sinematik, hentakan pendaratan kotak, ledakan cahaya emas, konfeti multi-gelombang, dan cue audio yang aktif otomatis saat mengundi hadiah bertier Grand Prize.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={gpDraft.enabled}
                  onClick={() => updateGrandPrizeField('enabled', !gpDraft.enabled)}
                  data-testid="toggle-grandPrizeExperienceEnabled"
                  className={`px-3 py-1 rounded text-[11px] font-mono font-semibold border transition-colors ${
                    gpDraft.enabled
                      ? 'bg-[#f5b942]/20 border-[#f5b942] text-[#fde68a]'
                      : 'bg-[#152236] border-[#263852] text-[#94a3b8]'
                  }`}
                >
                  {gpDraft.enabled ? 'AKTIF' : 'NONAKTIF'}
                </button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Play className="w-3.5 h-3.5 text-[#f5b942]" />}
                  onClick={handlePreviewCompleteGrandPrizeSequence}
                  data-testid="preview-grand-complete-sequence-btn"
                >
                  Pratinjau Penuh Grand Prize
                </Button>
                <Button
                  variant="tertiary"
                  size="sm"
                  leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  onClick={handleResetGrandPrizeDefaults}
                  data-testid="reset-grand-prize-defaults-btn"
                >
                  Reset ke Default
                </Button>
              </div>
            </div>

            {/* Grand Prize Intensity Presets */}
            <div className="rounded-lg bg-[#091A2E] border border-[#1B3654] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-[#F5F8FC]">
                    Preset Intensitas Grand Prize
                  </div>
                  <div className="text-[11px] text-[#7c90a8]">
                    Kegunaan: Pilih cepat tingkat kemeriahan efek Grand Prize, lalu Anda tetap bisa mengubah tiap slider secara manual di bawah.
                  </div>
                </div>
                <span className="font-mono text-[11px] text-[#F5B942] uppercase">
                  Preset Aktif: {gpDraft.intensityPreset}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { id: 'low', label: 'Rendah', desc: 'Halus & Elegan' },
                    { id: 'medium', label: 'Sedang', desc: 'Cahaya Panggung Seimbang' },
                    { id: 'high', label: 'Tinggi', desc: 'Dramatis Acara Utama' },
                    { id: 'epic', label: 'Epik', desc: 'Spektakel 4K Maksimal' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectGrandPreset(p.id)}
                    data-testid={`grand-preset-${p.id}`}
                    className={`px-3 py-2 rounded-md border text-left transition-colors ${
                      gpDraft.intensityPreset === p.id
                        ? 'bg-[#F5B942]/18 border-[#F5B942] text-[#FDE68A]'
                        : 'bg-[#0E243E] border-[#1E3A5F] text-[#cbd5e1] hover:border-[#38bdf8]/50'
                    }`}
                  >
                    <div className="font-mono text-xs font-bold uppercase">{p.label}</div>
                    <div className="text-[10px] text-[#94a3b8]">{p.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Dedicated Grand Prize Live Preview Controls */}
            <div className="rounded-lg bg-[#091A2E] border border-[#1B3654] p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-[#F5F8FC]">
                Tombol Uji Coba Animasi Grand Prize (Simulasi Aman — Tanpa Mengubah Database)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Box className="w-3.5 h-3.5 text-[#f5b942]" />}
                  onClick={handlePreviewGrandBoxIdle}
                  data-testid="preview-grand-box-idle-btn"
                >
                  Pratinjau Kotak Siaga
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Sparkles className="w-3.5 h-3.5 text-[#f5b942]" />}
                  onClick={handlePreviewGrandBoxOpening}
                  data-testid="preview-grand-box-opening-btn"
                >
                  Pratinjau Buka Kotak
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Sparkles className="w-3.5 h-3.5 text-[#20B8A0]" />}
                  onClick={handlePreviewGrandConfettiExplosion}
                  data-testid="preview-grand-confetti-explosion-btn"
                >
                  Pratinjau Ledakan Konfeti
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Play className="w-3.5 h-3.5 text-[#38bdf8]" />}
                  onClick={handlePreviewGrandWinnerCelebration}
                  data-testid="preview-grand-winner-celebration-btn"
                >
                  Pratinjau Selebrasi Pemenang
                </Button>
              </div>
            </div>

            {/* A. Animation Settings */}
            <div className="space-y-3" data-testid="grand-prize-section-animation">
              <div className="flex items-center justify-between border-b border-[#1B3654] pb-1.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#FDE68A]">
                  A. Pengaturan Animasi Kotak &amp; Transisi
                </h3>
                <label className="inline-flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gpDraft.enableCinematicZoom}
                    onChange={(e) =>
                      updateGrandPrizeField('enableCinematicZoom', e.target.checked)
                    }
                    data-testid="setting-gp-enableCinematicZoom"
                    className="rounded border-[#2a3f5f] bg-[#09121e] accent-[#F5B942]"
                  />
                  <span>Aktifkan Zoom Sinematik Panggung</span>
                </label>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <SliderControl
                  label="Durasi Kotak Turun ke Panggung"
                  description="Lama animasi kotak Grand Prize turun dramatis dari atas layar ke posisi tengah"
                  value={gpDraft.boxEntranceDuration}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.boxEntranceDuration.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.boxEntranceDuration.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.boxEntranceDuration.step}
                  unit="s"
                  onChange={(v) => updateGrandPrizeField('boxEntranceDuration', v)}
                  testId="setting-gp-boxEntranceDuration"
                />
                <SliderControl
                  label="Intensitas Pantulan Pendaratan Kotak"
                  description="Kekuatan efek hentakan elastis & gelombang kejut emas saat kotak mendarat di panggung"
                  value={gpDraft.boxLandingBounceIntensity}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.boxLandingBounceIntensity.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.boxLandingBounceIntensity.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.boxLandingBounceIntensity.step}
                  unit="%"
                  onChange={(v) => updateGrandPrizeField('boxLandingBounceIntensity', v)}
                  testId="setting-gp-boxLandingBounceIntensity"
                />
                <SliderControl
                  label="Intensitas Animasi Siaga Kotak (Idle)"
                  description="Kekuatan efek kotak melayang 3D, aura emas berlapis, & gelombang energi sebelum dibuka"
                  value={gpDraft.boxIdleAnimationIntensity}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.boxIdleAnimationIntensity.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.boxIdleAnimationIntensity.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.boxIdleAnimationIntensity.step}
                  unit="%"
                  onChange={(v) => updateGrandPrizeField('boxIdleAnimationIntensity', v)}
                  testId="setting-gp-boxIdleAnimationIntensity"
                />
                <SliderControl
                  label="Durasi Pembukaan Kotak Grand Prize"
                  description="Lama animasi tutup kotak terbuka penuh disertai ledakan cahaya emas sinematik"
                  value={gpDraft.boxOpeningAnimationDuration}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.boxOpeningAnimationDuration.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.boxOpeningAnimationDuration.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.boxOpeningAnimationDuration.step}
                  unit="s"
                  onChange={(v) => updateGrandPrizeField('boxOpeningAnimationDuration', v)}
                  testId="setting-gp-boxOpeningAnimationDuration"
                />
                <SliderControl
                  label="Durasi Tampil Hadiah Utama"
                  description="Lama jeda pameran foto hadiah Grand Prize yang melayang di tengah layar"
                  value={gpDraft.prizeRevealDuration}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.prizeRevealDuration.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.prizeRevealDuration.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.prizeRevealDuration.step}
                  unit="s"
                  onChange={(v) => updateGrandPrizeField('prizeRevealDuration', v)}
                  testId="setting-gp-prizeRevealDuration"
                />
                <SliderControl
                  label="Kecepatan Transisi Pengumuman Pemenang"
                  description="Ritme kemunculan bertahap antara lencana Grand Prize, nama pemenang, dan info hadiah"
                  value={gpDraft.winnerRevealTransitionSpeed}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.winnerRevealTransitionSpeed.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.winnerRevealTransitionSpeed.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.winnerRevealTransitionSpeed.step}
                  unit="s"
                  onChange={(v) => updateGrandPrizeField('winnerRevealTransitionSpeed', v)}
                  testId="setting-gp-winnerRevealTransitionSpeed"
                />
              </div>
            </div>

            {/* B. Confetti Settings */}
            <div className="space-y-3" data-testid="grand-prize-section-confetti">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1B3654] pb-1.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#FDE68A]">
                  B. Pengaturan Konfeti Perayaan
                </h3>
                <div className="flex items-center gap-4">
                  <label className="inline-flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={gpDraft.confettiEnabled}
                      onChange={(e) =>
                        updateGrandPrizeField('confettiEnabled', e.target.checked)
                      }
                      data-testid="setting-gp-confettiEnabled"
                      className="rounded border-[#2a3f5f] bg-[#09121e] accent-[#F5B942]"
                    />
                    <span>Aktifkan Konfeti</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={gpDraft.enableContinuousAmbientParticles}
                      onChange={(e) =>
                        updateGrandPrizeField(
                          'enableContinuousAmbientParticles',
                          e.target.checked
                        )
                      }
                      data-testid="setting-gp-enableContinuousAmbientParticles"
                      className="rounded border-[#2a3f5f] bg-[#09121e] accent-[#F5B942]"
                    />
                    <span>Partikel Atmosfer Berkelanjutan</span>
                  </label>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <SliderControl
                  label="Jumlah Partikel Konfeti"
                  description="Total potongan konfeti yang ditembakkan dalam setiap ledakan perayaan"
                  value={gpDraft.confettiParticleQuantity}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiParticleQuantity.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiParticleQuantity.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiParticleQuantity.step}
                  unit=""
                  onChange={(v) => updateGrandPrizeField('confettiParticleQuantity', v)}
                  testId="setting-gp-confettiParticleQuantity"
                />
                <SliderControl
                  label="Ukuran Konfeti"
                  description="Skala besar-kecilnya pita konfeti dan bintang berkilau di layar"
                  value={gpDraft.confettiSize}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiSize.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiSize.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiSize.step}
                  unit="%"
                  onChange={(v) => updateGrandPrizeField('confettiSize', v)}
                  testId="setting-gp-confettiSize"
                />
                <SliderControl
                  label="Kecepatan Jatuh Konfeti"
                  description="Kecepatan gravitasi saat konfeti melayang turun dari atas ke bawah layar"
                  value={gpDraft.confettiFallingSpeed}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiFallingSpeed.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiFallingSpeed.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiFallingSpeed.step}
                  unit="%"
                  onChange={(v) => updateGrandPrizeField('confettiFallingSpeed', v)}
                  testId="setting-gp-confettiFallingSpeed"
                />
                <SliderControl
                  label="Lebar Sebaran Konfeti"
                  description="Jangkauan semburan meriam konfeti secara horizontal di seluruh lebar layar"
                  value={gpDraft.confettiSpreadIntensity}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiSpreadIntensity.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiSpreadIntensity.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiSpreadIntensity.step}
                  unit="%"
                  onChange={(v) => updateGrandPrizeField('confettiSpreadIntensity', v)}
                  testId="setting-gp-confettiSpreadIntensity"
                />
                <SliderControl
                  label="Kecepatan Putaran Konfeti"
                  description="Kecepatan berputar/berkilau tiap lembar pita konfeti saat melayang di udara"
                  value={gpDraft.confettiRotationSpeed}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiRotationSpeed.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiRotationSpeed.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiRotationSpeed.step}
                  unit="%"
                  onChange={(v) => updateGrandPrizeField('confettiRotationSpeed', v)}
                  testId="setting-gp-confettiRotationSpeed"
                />
                <SliderControl
                  label="Jumlah Gelombang Konfeti"
                  description="Berapa kali tembakan konfeti susulan dari sisi kiri & kanan panggung secara serentak"
                  value={gpDraft.celebrationWavesCount}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.celebrationWavesCount.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.celebrationWavesCount.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.celebrationWavesCount.step}
                  unit=""
                  onChange={(v) => updateGrandPrizeField('celebrationWavesCount', v)}
                  testId="setting-gp-celebrationWavesCount"
                />
                <SliderControl
                  label="Jeda Antar Gelombang Konfeti"
                  description="Selang waktu (detik) antara gelombang konfeti kiri/kanan berikutnya"
                  value={gpDraft.confettiWaveInterval}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiWaveInterval.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiWaveInterval.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiWaveInterval.step}
                  unit="s"
                  onChange={(v) => updateGrandPrizeField('confettiWaveInterval', v)}
                  testId="setting-gp-confettiWaveInterval"
                />
                <SliderControl
                  label="Durasi Konfeti Aktif"
                  description="Lama total gelombang konfeti dan hujan kilau emas berlangsung di layar"
                  value={gpDraft.confettiDuration}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiDuration.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiDuration.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiDuration.step}
                  unit="s"
                  onChange={(v) => updateGrandPrizeField('confettiDuration', v)}
                  testId="setting-gp-confettiDuration"
                />
              </div>
            </div>

            {/* C. Particle and Lighting Settings */}
            <div className="space-y-3" data-testid="grand-prize-section-lighting">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1B3654] pb-1.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#FDE68A]">
                  C. Pengaturan Partikel &amp; Pencahayaan Panggung
                </h3>
                <div className="flex items-center gap-4">
                  <label className="inline-flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={gpDraft.enableAnimatedLightSweeps}
                      onChange={(e) =>
                        updateGrandPrizeField('enableAnimatedLightSweeps', e.target.checked)
                      }
                      data-testid="setting-gp-enableAnimatedLightSweeps"
                      className="rounded border-[#2a3f5f] bg-[#09121e] accent-[#F5B942]"
                    />
                    <span>Aktifkan Sapuan Kilau Cahaya</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={gpDraft.enableBackgroundLightingEffects}
                      onChange={(e) =>
                        updateGrandPrizeField(
                          'enableBackgroundLightingEffects',
                          e.target.checked
                        )
                      }
                      data-testid="setting-gp-enableBackgroundLightingEffects"
                      className="rounded border-[#2a3f5f] bg-[#09121e] accent-[#F5B942]"
                    />
                    <span>Aktifkan Efek Pencahayaan Latar</span>
                  </label>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <SliderControl
                  label="Jumlah Partikel Emas"
                  description="Kepadatan hujan partikel emas dari atas layar serta bola cahaya di sekitar kotak"
                  value={gpDraft.goldenParticleQuantity}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.goldenParticleQuantity.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.goldenParticleQuantity.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.goldenParticleQuantity.step}
                  unit=""
                  onChange={(v) => updateGrandPrizeField('goldenParticleQuantity', v)}
                  testId="setting-gp-goldenParticleQuantity"
                />
                <SliderControl
                  label="Intensitas Kilau Bintang (Sparkle)"
                  description="Tingkat kecerahan bintang berkilau 4-sudut di sekitar kotak dan Kartu Pemenang"
                  value={gpDraft.sparkleIntensity}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.sparkleIntensity.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.sparkleIntensity.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.sparkleIntensity.step}
                  unit="%"
                  onChange={(v) => updateGrandPrizeField('sparkleIntensity', v)}
                  testId="setting-gp-sparkleIntensity"
                />
                <SliderControl
                  label="Intensitas Aura Cahaya Sekitar"
                  description="Kecerahan pendaran atmosfer emas & biru BCA di latar belakang panggung"
                  value={gpDraft.ambientGlowIntensity}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.ambientGlowIntensity.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.ambientGlowIntensity.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.ambientGlowIntensity.step}
                  unit="%"
                  onChange={(v) => updateGrandPrizeField('ambientGlowIntensity', v)}
                  testId="setting-gp-ambientGlowIntensity"
                />
                <SliderControl
                  label="Intensitas Ledakan Cahaya Emas"
                  description="Kecerahan ledakan cahaya saat kotak mendarat dan saat tutup kotak terbuka"
                  value={gpDraft.goldenLightBurstIntensity}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.goldenLightBurstIntensity.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.goldenLightBurstIntensity.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.goldenLightBurstIntensity.step}
                  unit="%"
                  onChange={(v) => updateGrandPrizeField('goldenLightBurstIntensity', v)}
                  testId="setting-gp-goldenLightBurstIntensity"
                />
                <SliderControl
                  label="Ukuran Pendaran Cahaya Radial"
                  description="Lebar diameter pendaran cahaya emas melingkar di belakang kotak undian"
                  value={gpDraft.radialGlowSize}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.radialGlowSize.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.radialGlowSize.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.radialGlowSize.step}
                  unit="%"
                  onChange={(v) => updateGrandPrizeField('radialGlowSize', v)}
                  testId="setting-gp-radialGlowSize"
                />
                <SliderControl
                  label="Intensitas Cahaya Bingkai Pemenang"
                  description="Kecerahan efek gradasi cahaya yang mengalir di tepi bingkai Kartu Pemenang"
                  value={gpDraft.borderGlowIntensity}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.borderGlowIntensity.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.borderGlowIntensity.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.borderGlowIntensity.step}
                  unit="%"
                  onChange={(v) => updateGrandPrizeField('borderGlowIntensity', v)}
                  testId="setting-gp-borderGlowIntensity"
                />
              </div>
            </div>

            {/* D. Color Customization */}
            <div className="space-y-3" data-testid="grand-prize-section-colors">
              <div className="border-b border-[#1B3654] pb-1.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#FDE68A]">
                  D. Kustomisasi Warna Perayaan (Selaras Brand BCA × CitraLand)
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg bg-[#091A2E] border border-[#1B3654] p-3 space-y-1.5">
                  <label className="block text-xs font-semibold text-[#F5F8FC]">
                    Warna Utama Perayaan
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={gpDraft.primaryCelebrationColor}
                      onChange={(e) =>
                        updateGrandPrizeField('primaryCelebrationColor', e.target.value)
                      }
                      data-testid="setting-gp-primaryCelebrationColor"
                      className="h-8 w-12 rounded border border-[#2a3f5f] bg-transparent cursor-pointer"
                    />
                    <span className="font-mono text-xs text-[#fde68a]">
                      {gpDraft.primaryCelebrationColor}
                    </span>
                  </div>
                </div>

                <div className="rounded-lg bg-[#091A2E] border border-[#1B3654] p-3 space-y-1.5">
                  <label className="block text-xs font-semibold text-[#F5F8FC]">
                    Warna Sekunder Perayaan
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={gpDraft.secondaryCelebrationColor}
                      onChange={(e) =>
                        updateGrandPrizeField('secondaryCelebrationColor', e.target.value)
                      }
                      data-testid="setting-gp-secondaryCelebrationColor"
                      className="h-8 w-12 rounded border border-[#2a3f5f] bg-transparent cursor-pointer"
                    />
                    <span className="font-mono text-xs text-[#38bdf8]">
                      {gpDraft.secondaryCelebrationColor}
                    </span>
                  </div>
                </div>

                <div className="rounded-lg bg-[#091A2E] border border-[#1B3654] p-3 space-y-1.5">
                  <label className="block text-xs font-semibold text-[#F5F8FC]">
                    Warna Pendaran (Glow)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={gpDraft.glowColor}
                      onChange={(e) => updateGrandPrizeField('glowColor', e.target.value)}
                      data-testid="setting-gp-glowColor"
                      className="h-8 w-12 rounded border border-[#2a3f5f] bg-transparent cursor-pointer"
                    />
                    <span className="font-mono text-xs text-[#fde68a]">
                      {gpDraft.glowColor}
                    </span>
                  </div>
                </div>

                <div className="rounded-lg bg-[#091A2E] border border-[#1B3654] p-3 space-y-1.5">
                  <label className="block text-xs font-semibold text-[#F5F8FC]">
                    Warna Aksen Kartu Pemenang
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={gpDraft.winnerCardAccentColor}
                      onChange={(e) =>
                        updateGrandPrizeField('winnerCardAccentColor', e.target.value)
                      }
                      data-testid="setting-gp-winnerCardAccentColor"
                      className="h-8 w-12 rounded border border-[#2a3f5f] bg-transparent cursor-pointer"
                    />
                    <span className="font-mono text-xs text-[#fde68a]">
                      {gpDraft.winnerCardAccentColor}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-lg bg-[#091A2E] border border-[#1B3654] p-3 space-y-1.5">
                  <label className="block text-xs font-semibold text-[#F5F8FC]">
                    Palet Warna Konfeti (Kode Hex dipisah koma)
                  </label>
                  <input
                    type="text"
                    value={gpDraft.confettiColorPalette.join(', ')}
                    onChange={(e) =>
                      updateGrandPrizeField(
                        'confettiColorPalette',
                        e.target.value
                          .split(',')
                          .map((c) => c.trim())
                          .filter(Boolean)
                      )
                    }
                    data-testid="setting-gp-confettiColorPalette"
                    className="w-full px-2.5 py-1.5 rounded bg-[#071526] border border-[#1E3A5F] font-mono text-xs text-white"
                  />
                </div>
                <div className="rounded-lg bg-[#091A2E] border border-[#1B3654] p-3 space-y-1.5">
                  <label className="block text-xs font-semibold text-[#F5F8FC]">
                    Palet Warna Partikel (Kode Hex dipisah koma)
                  </label>
                  <input
                    type="text"
                    value={gpDraft.particleColorPalette.join(', ')}
                    onChange={(e) =>
                      updateGrandPrizeField(
                        'particleColorPalette',
                        e.target.value
                          .split(',')
                          .map((c) => c.trim())
                          .filter(Boolean)
                      )
                    }
                    data-testid="setting-gp-particleColorPalette"
                    className="w-full px-2.5 py-1.5 rounded bg-[#071526] border border-[#1E3A5F] font-mono text-xs text-white"
                  />
                </div>
              </div>
            </div>

            {/* E. Celebration Timing */}
            <div className="space-y-3" data-testid="grand-prize-section-timing">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1B3654] pb-1.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#FDE68A]">
                  E. Pengaturan Waktu Perayaan (Timing)
                </h3>
                <label className="inline-flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gpDraft.autoTransitionToNextState}
                    onChange={(e) =>
                      updateGrandPrizeField('autoTransitionToNextState', e.target.checked)
                    }
                    data-testid="setting-gp-autoTransitionToNextState"
                    className="rounded border-[#2a3f5f] bg-[#09121e] accent-[#F5B942]"
                  />
                  <span>Otomatis Lanjut ke Tahap Berikutnya (Opsional)</span>
                </label>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <SliderControl
                  label="Durasi Perayaan Awal"
                  description="Lama ledakan perayaan utama tepat setelah pemenang Grand Prize terungkap"
                  value={gpDraft.initialCelebrationDuration}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.initialCelebrationDuration.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.initialCelebrationDuration.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.initialCelebrationDuration.step}
                  unit="s"
                  onChange={(v) => updateGrandPrizeField('initialCelebrationDuration', v)}
                  testId="setting-gp-initialCelebrationDuration"
                />
                <SliderControl
                  label="Waktu Masuk Gelombang Konfeti"
                  description="Jeda waktu setelah ledakan awal sebelum tembakan konfeti kiri/kanan masuk"
                  value={gpDraft.confettiWaveTiming}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiWaveTiming.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiWaveTiming.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.confettiWaveTiming.step}
                  unit="s"
                  onChange={(v) => updateGrandPrizeField('confettiWaveTiming', v)}
                  testId="setting-gp-confettiWaveTiming"
                />
                <SliderControl
                  label="Waktu Masuk Partikel Sekunder"
                  description="Jeda sebelum hujan partikel emas dari atas dan bintang berkilau mulai turun"
                  value={gpDraft.secondaryParticleTiming}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.secondaryParticleTiming.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.secondaryParticleTiming.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.secondaryParticleTiming.step}
                  unit="s"
                  onChange={(v) => updateGrandPrizeField('secondaryParticleTiming', v)}
                  testId="setting-gp-secondaryParticleTiming"
                />
                <SliderControl
                  label="Durasi Siklus Denyut Kartu Pemenang"
                  description="Kecepatan ritme denyut aura & napas cahaya pada Kartu Pemenang saat standby selebrasi"
                  value={gpDraft.winnerCardIdleAnimationDuration}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.winnerCardIdleAnimationDuration.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.winnerCardIdleAnimationDuration.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.winnerCardIdleAnimationDuration.step}
                  unit="s"
                  onChange={(v) => updateGrandPrizeField('winnerCardIdleAnimationDuration', v)}
                  testId="setting-gp-winnerCardIdleAnimationDuration"
                />
                {gpDraft.autoTransitionToNextState && (
                  <SliderControl
                    label="Jeda Transisi Otomatis"
                    description="Berapa detik setelah selebrasi sebelum layar berpindah otomatis ke tahap berikutnya"
                    value={gpDraft.autoTransitionDelaySeconds}
                    min={GRAND_PRIZE_EXPERIENCE_BOUNDS.autoTransitionDelaySeconds.min}
                    max={GRAND_PRIZE_EXPERIENCE_BOUNDS.autoTransitionDelaySeconds.max}
                    step={GRAND_PRIZE_EXPERIENCE_BOUNDS.autoTransitionDelaySeconds.step}
                    unit="s"
                    onChange={(v) => updateGrandPrizeField('autoTransitionDelaySeconds', v)}
                    testId="setting-gp-autoTransitionDelaySeconds"
                  />
                )}
              </div>
            </div>

            {/* F. Sound Effects (If Supported) */}
            <div className="space-y-3" data-testid="grand-prize-section-sound">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1B3654] pb-1.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#FDE68A]">
                  F. Konfigurasi Efek Suara Khusus Grand Prize
                </h3>
                <label className="inline-flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gpDraft.soundEnabled}
                    onChange={(e) => updateGrandPrizeField('soundEnabled', e.target.checked)}
                    data-testid="setting-gp-soundEnabled"
                    className="rounded border-[#2a3f5f] bg-[#09121e] accent-[#F5B942]"
                  />
                  <span>Aktifkan Efek Suara Grand Prize</span>
                </label>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <label className="flex items-center gap-2 rounded bg-[#091A2E] border border-[#1B3654] p-2.5 text-xs text-[#cbd5e1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gpDraft.boxLandingSound}
                    onChange={(e) => updateGrandPrizeField('boxLandingSound', e.target.checked)}
                    data-testid="setting-gp-boxLandingSound"
                    className="rounded border-[#2a3f5f] bg-[#09121e] accent-[#F5B942]"
                  />
                  <span>Suara Kotak Mendarat</span>
                </label>
                <label className="flex items-center gap-2 rounded bg-[#091A2E] border border-[#1B3654] p-2.5 text-xs text-[#cbd5e1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gpDraft.boxOpeningSound}
                    onChange={(e) => updateGrandPrizeField('boxOpeningSound', e.target.checked)}
                    data-testid="setting-gp-boxOpeningSound"
                    className="rounded border-[#2a3f5f] bg-[#09121e] accent-[#F5B942]"
                  />
                  <span>Suara Kotak Terbuka</span>
                </label>
                <label className="flex items-center gap-2 rounded bg-[#091A2E] border border-[#1B3654] p-2.5 text-xs text-[#cbd5e1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gpDraft.grandPrizeRevealSound}
                    onChange={(e) =>
                      updateGrandPrizeField('grandPrizeRevealSound', e.target.checked)
                    }
                    data-testid="setting-gp-grandPrizeRevealSound"
                    className="rounded border-[#2a3f5f] bg-[#09121e] accent-[#F5B942]"
                  />
                  <span>Suara Ungkap Grand Prize</span>
                </label>
                <label className="flex items-center gap-2 rounded bg-[#091A2E] border border-[#1B3654] p-2.5 text-xs text-[#cbd5e1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gpDraft.winnerCelebrationSound}
                    onChange={(e) =>
                      updateGrandPrizeField('winnerCelebrationSound', e.target.checked)
                    }
                    data-testid="setting-gp-winnerCelebrationSound"
                    className="rounded border-[#2a3f5f] bg-[#09121e] accent-[#F5B942]"
                  />
                  <span>Suara Selebrasi Pemenang</span>
                </label>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <SliderControl
                  label="Volume Efek Suara Grand Prize"
                  description="Tingkat volume utama untuk seluruh efek suara eksklusif Grand Prize di panggung"
                  value={gpDraft.soundVolume}
                  min={GRAND_PRIZE_EXPERIENCE_BOUNDS.soundVolume.min}
                  max={GRAND_PRIZE_EXPERIENCE_BOUNDS.soundVolume.max}
                  step={GRAND_PRIZE_EXPERIENCE_BOUNDS.soundVolume.step}
                  unit="%"
                  onChange={(v) => updateGrandPrizeField('soundVolume', v)}
                  testId="setting-gp-soundVolume"
                />
              </div>
            </div>
          </section>

          {/* 6B. SOROTAN GRAND PRIZE PADA 3D ORBITAL SHOWCASE */}
          <section
            className="rounded-xl bg-[#0D243D] border border-[#F5B942]/35 p-4 space-y-3.5"
            data-testid="grand-prize-animation-settings-section"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1B3654] pb-3">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-[#f5b942]" />
                <div>
                  <h2 className="text-sm font-bold text-white">Sorotan Grand Prize pada 3D Orbital Showcase</h2>
                  <p className="text-[11px] text-[#7c90a8]">
                    Kegunaan: Efek spesial otomatis saat kartu Grand Prize sampai di posisi paling depan pada carousel 3D — rotasi melambat, kartu membesar 1.15x, muncul cincin &amp; kilatan emas, serta berhenti lebih lama.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.enableGrandPrizeAnimation}
                  onClick={() =>
                    updateField('enableGrandPrizeAnimation', !draft.enableGrandPrizeAnimation)
                  }
                  data-testid="toggle-enableGrandPrizeAnimation"
                  className={`px-3 py-1 rounded text-[11px] font-mono font-semibold border transition-colors ${
                    draft.enableGrandPrizeAnimation
                      ? 'bg-[#f5b942]/20 border-[#f5b942] text-[#fde68a]'
                      : 'bg-[#152236] border-[#263852] text-[#94a3b8]'
                  }`}
                >
                  {draft.enableGrandPrizeAnimation ? 'AKTIF' : 'NONAKTIF'}
                </button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Sparkles className="w-3.5 h-3.5 text-[#f5b942]" />}
                  onClick={handlePreviewGrandPrizeAnimation}
                  data-testid="preview-grand-prize-animation-section-btn"
                >
                  Pratinjau Sorotan 3D Orbit
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <SliderControl
                label="Durasi Berhenti Grand Prize"
                description="Lama kartu Grand Prize berhenti khusus di depan pada 3D Orbital Showcase (default 4 detik)"
                value={draft.grandPrizeHoldDuration}
                min={b.grandPrizeHoldDuration.min}
                max={b.grandPrizeHoldDuration.max}
                step={b.grandPrizeHoldDuration.step}
                unit="s"
                onChange={(v) => updateField('grandPrizeHoldDuration', v)}
                testId="setting-grandPrizeHoldDuration"
              />
              <SliderControl
                label="Pengali Skala Grand Prize"
                description="Seberapa besar kartu Grand Prize membesar dibanding kartu hadiah reguler di depan (default 1.15x)"
                value={draft.grandPrizeScaleMultiplier}
                min={b.grandPrizeScaleMultiplier.min}
                max={b.grandPrizeScaleMultiplier.max}
                step={b.grandPrizeScaleMultiplier.step}
                unit="x"
                onChange={(v) => updateField('grandPrizeScaleMultiplier', v)}
                testId="setting-grandPrizeScaleMultiplier"
              />
              <SliderControl
                label="Intensitas Lampu Sorot Emas"
                description="Tingkat kecerahan cahaya sorot emas volumetrik di belakang kartu Grand Prize"
                value={draft.grandSpotlightIntensity}
                min={b.grandSpotlightIntensity.min}
                max={b.grandSpotlightIntensity.max}
                step={b.grandSpotlightIntensity.step}
                unit="%"
                onChange={(v) => updateField('grandSpotlightIntensity', v)}
                testId="setting-grandSpotlightIntensity"
              />
              <SliderControl
                label="Intensitas Efek Cincin Emas"
                description="Kecerahan cincin emas konsentris yang melebar di belakang kartu Grand Prize"
                value={draft.grandRingIntensity}
                min={b.grandRingIntensity.min}
                max={b.grandRingIntensity.max}
                step={b.grandRingIntensity.step}
                unit="%"
                onChange={(v) => updateField('grandRingIntensity', v)}
                testId="setting-grandRingIntensity"
              />
              <SliderControl
                label="Intensitas Partikel Emas Orbit"
                description="Kepadatan butiran cahaya emas melayang di sekeliling kartu Grand Prize saat disorot"
                value={draft.grandParticleIntensity}
                min={b.grandParticleIntensity.min}
                max={b.grandParticleIntensity.max}
                step={b.grandParticleIntensity.step}
                unit="%"
                onChange={(v) => updateField('grandParticleIntensity', v)}
                testId="setting-grandParticleIntensity"
              />
              <SliderControl
                label="Durasi Muncul Kartu Sorotan"
                description="Lama animasi kartu Grand Prize maju ke depan disertai munculnya label GRAND PRIZE"
                value={draft.grandCardEntranceDuration}
                min={b.grandCardEntranceDuration.min}
                max={b.grandCardEntranceDuration.max}
                step={b.grandCardEntranceDuration.step}
                unit="s"
                onChange={(v) => updateField('grandCardEntranceDuration', v)}
                testId="setting-grandCardEntranceDuration"
              />
              <SliderControl
                label="Durasi Sapuan Kilat Emas"
                description="Lama kilatan cahaya emas metalik yang menyapu permukaan kartu Grand Prize saat masuk"
                value={draft.grandLightSweepDuration}
                min={b.grandLightSweepDuration.min}
                max={b.grandLightSweepDuration.max}
                step={b.grandLightSweepDuration.step}
                unit="s"
                onChange={(v) => updateField('grandLightSweepDuration', v)}
                testId="setting-grandLightSweepDuration"
              />
              <SliderControl
                label="Durasi Keluar Sorotan Grand Prize"
                description="Lama efek sorotan emas memudar halus & kartu mengecil kembali sebelum orbit berputar lagi"
                value={draft.grandPrizeExitDuration}
                min={b.grandPrizeExitDuration.min}
                max={b.grandPrizeExitDuration.max}
                step={b.grandPrizeExitDuration.step}
                unit="s"
                onChange={(v) => updateField('grandPrizeExitDuration', v)}
                testId="setting-grandPrizeExitDuration"
              />
            </div>
          </section>
          </>
          )}
        </div>

        {/* RIGHT COLUMN: Sticky Embedded 16:9 Live Preview Stage & Safe Simulation Triggers */}
        <div className="xl:col-span-5 xl:sticky xl:top-16 space-y-3">
          <div className="rounded-md bg-[#0D243D] border border-[#1B3654] overflow-hidden">
            <div className="px-3.5 py-2.5 bg-[#091D35] border-b border-[#1B3654] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Monitor className="w-4 h-4 text-[#20B8A0]" />
                <span className="font-mono text-xs font-semibold text-[#F5F8FC] uppercase tracking-wider">
                  Pratinjau Aman (Simulasi Lokal)
                </span>
              </div>
              <span className="px-2 py-0.5 rounded bg-[#F5B942]/15 border border-[#F5B942]/40 font-mono text-[10px] text-[#F5B942]">
                SIMULASI SAJA · TANPA UBAH DB
              </span>
            </div>

            {/* Embedded Scaled 1920x1080 Stage Preview Viewport */}
            <div
              ref={previewViewportRef}
              className="relative w-full aspect-video bg-[#071B32] overflow-hidden border-b border-[#1B3654]"
              data-testid="animation-preview-viewport"
            >
              <div
                style={{
                  left: 0,
                  top: 0,
                  width: 1920,
                  height: 1080,
                  transform: `scale(${previewScale})`,
                  transformOrigin: 'top left',
                }}
                className="stage pointer-events-none select-none"
              >
                <Backdrop
                  phase={previewScene}
                  enableAtmosphericParticles={draft.enableAtmosphericParticles}
                  renderingQuality={draft.renderingQuality}
                />
                <div className="scene-area">
                  <div className="scene">
                    {previewScene === 'WELCOME' ? (
                      <WelcomeSlideshow
                        runnerCount={previewEligibleCount}
                        totalWinners={
                          previewWelcomePrizes.length > 0
                            ? previewWelcomePrizes.reduce((acc, p) => acc + p.quantity, 0)
                            : 0
                        }
                        prizes={previewWelcomePrizes}
                        confirmedWinners={previewConfirmedWinners}
                        branding={{
                          tagline: draft.tagline,
                          showTagline: draft.showTagline,
                        }}
                        animationSettings={draft}
                        stageScale={1}
                        previewGrandNonce={previewGrandNonce}
                        activeScene={previewScene}
                        isEmbeddedPreview
                        previewSlideOverride={previewSlideOverride}
                        previewSlideNonce={previewSlideNonce}
                      />
                    ) : (
                      <GrandDrawMachine
                        scene={previewScene}
                        prize={PREVIEW_DUMMY_PRIZE}
                        poolSize={1000}
                        countdown={0}
                        drawNumber={1}
                        totalDraws={1}
                        completedDraws={0}
                        winner={PREVIEW_DUMMY_WINNER}
                        sampleBibs={PREVIEW_SAMPLE_BIBS}
                        animationSettings={draft}
                        previewRunNonce={previewNonce}
                        previewOnlyBoxShake={previewOnlyBoxShake}
                        previewStartAtDigitPhase={previewStartAtDigitPhase}
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Preview Action Controls */}
            <div className="p-4 space-y-3.5">
              <div className="flex items-center justify-between text-xs font-mono bg-[#091D35] px-3 py-2 rounded border border-[#1B3654]">
                <span className="text-[#7c90a8]">STATUS:</span>
                <span className="text-[#20B8A0] font-semibold truncate ml-2" data-testid="preview-status-label">
                  {activePreviewLabel}
                </span>
              </div>

              {/* Primary Preview Actions Requested in Specification */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Play className="w-3.5 h-3.5" />}
                  onClick={handlePreviewCompleteSequence}
                  data-testid="preview-complete-sequence-btn"
                >
                  Pratinjau Urutan Lengkap
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Sparkles className="w-3.5 h-3.5" />}
                  onClick={handlePreviewReelAndDigits}
                  data-testid="preview-animation-btn"
                >
                  Pratinjau Reel &amp; Kunci Digit
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Orbit className="w-3.5 h-3.5" />}
                  onClick={handlePreviewOrbitOnly}
                  data-testid="preview-orbit-btn"
                >
                  Pratinjau Orbit &amp; Penyerapan
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Box className="w-3.5 h-3.5 text-[#f5b942]" />}
                  onClick={() => stageSync.triggerBoxOpening()}
                  data-testid="crm-trigger-box-opening-btn"
                >
                  Buka Kotak di Proyektor
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<RefreshCw className="w-3.5 h-3.5 text-[#38bdf8]" />}
                  onClick={() => stageSync.resetGiftBox()}
                  data-testid="crm-reset-gift-box-btn"
                >
                  Tutup Ulang Kotak
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Box className="w-3.5 h-3.5" />}
                  onClick={handlePreviewBoxOpening}
                  data-testid="preview-box-btn"
                >
                  Pratinjau Getar &amp; Buka Kotak
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Orbit className="w-3.5 h-3.5" />}
                  onClick={handlePreviewWelcomePrizeOrbit}
                  data-testid="preview-welcome-prize-orbit-btn"
                >
                  Pratinjau 3D Orbit Hadiah
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Sparkles className="w-3.5 h-3.5 text-[#f5b942]" />}
                  onClick={handlePreviewGrandPrizeAnimation}
                  data-testid="preview-grand-prize-animation-btn"
                >
                  Pratinjau Sorotan Grand Prize
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Layers className="w-3.5 h-3.5 text-[#f5b942]" />}
                  onClick={handlePreviewSlideshowBrandWelcome}
                  data-testid="preview-bench-brand-welcome-btn"
                >
                  Pratinjau Brand Welcome (HAL 1)
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Layers className="w-3.5 h-3.5 text-[#10A97D]" />}
                  onClick={handlePreviewSlideshowOrbitalShowcase}
                  data-testid="preview-bench-orbital-showcase-btn"
                >
                  Pratinjau Orbital Showcase (HAL 2)
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Layers className="w-3.5 h-3.5 text-[#25c6c0]" />}
                  onClick={handlePreviewSlideshowPage2}
                  data-testid="preview-bench-slide2-btn"
                >
                  Pratinjau Today&apos;s Prizes
                </Button>
              </div>

              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 text-xs text-[#94a3b8] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={mirrorToStageProjector}
                    onChange={(e) => setMirrorToStageProjector(e.target.checked)}
                    className="rounded border-[#2a3f5f] bg-[#09121e] accent-[#0068B5]"
                  />
                  <span>Tampilkan pratinjau juga ke proyektor `/stage` (saat standby)</span>
                </label>

                <Button
                  variant="tertiary"
                  size="sm"
                  leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  onClick={handleResetPreviewStage}
                  data-testid="preview-reset-btn"
                >
                  Reset Pratinjau
                </Button>
              </div>
            </div>
          </div>

          {/* Synchronized Sequence Breakdown Summary Card */}
          <div className="rounded-md bg-[#0D243D] border border-[#1B3654] p-4 space-y-2.5 font-mono text-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#94a3b8]">
              Ringkasan Durasi Urutan 6-Adegan Aktif
            </div>
            <div className="flex justify-between text-[#cbd5e1]">
              <span>Adegan 01 — Orbit Nomor BIB ({draft.orbitDirection === 'clockwise' ? 'Searah Jarum Jam' : 'Berlawanan'}):</span>
              <span className="text-white font-bold">{schedule.orbitSec.toFixed(2)}s</span>
            </div>
            <div className="flex justify-between text-[#cbd5e1]">
              <span>Adegan 02 — Penyerapan &amp; Getaran Kotak:</span>
              <span className="text-white font-bold">{schedule.convergenceSec.toFixed(2)}s</span>
            </div>
            <div className="flex justify-between text-[#cbd5e1]">
              <span>Adegan 03 — Pembukaan Tutup Kotak:</span>
              <span className="text-white font-bold">{schedule.boxOpeningSec.toFixed(2)}s</span>
            </div>
            <div className="flex justify-between text-[#cbd5e1]">
              <span>Adegan 04 — Guliran Reel 3-Kartu:</span>
              <span className="text-white font-bold">{schedule.reelSpinSec.toFixed(2)}s</span>
            </div>
            <div className="flex justify-between text-[#cbd5e1]">
              <span>Adegan 05 — Kunci 6 Digit ({draft.revealDirection === 'left-to-right' ? 'Kiri→Kanan' : 'Kanan→Kiri'}):</span>
              <span className="text-white font-bold">{schedule.digitRevealTotalSec.toFixed(2)}s</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-[#1a2940] text-[#fcd34d]">
              <span>Total Waktu Undian Hingga Pemenang:</span>
              <span className="font-bold">
                {schedule.totalSequenceAfterCountdownSec.toFixed(2)}s
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
