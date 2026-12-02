import { resolveGrandPrizeExperienceSettings } from '@/constants/animationSettings';
import type {
  DrawAnimationSettings,
  DrawSettings,
  StageAudioCueMeta,
  StageAudioCueName,
  StageLiveEffectOverrides,
} from '@/types';
import { soundEngine } from './audio';

export function normalizePercentVolume(raw: number | undefined | null, fallbackPct = 85): number {
  if (raw === undefined || raw === null || !Number.isFinite(raw)) return fallbackPct;
  // Handle legacy 0.0..1.0 scale cleanly alongside 0..100 scale
  if (raw > 0 && raw <= 1) return Math.round(raw * 100);
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export interface ResolvedStageAudioState {
  masterEnabled: boolean;
  sfxEnabled: boolean;
  muted: boolean;
  volumeNormalized: number; // 0.0 .. 1.0
  volumePercent: number; // 0 .. 100
  grandPrizeAudioEnabled: boolean;
  boxLandingSound: boolean;
  boxOpeningSound: boolean;
  grandPrizeRevealSound: boolean;
  winnerCelebrationSound: boolean;
}

export function resolveStageAudioState(params: {
  liveEffectOverrides?: StageLiveEffectOverrides;
  animationSettings?: DrawAnimationSettings;
  drawSettings?: Partial<DrawSettings> | null;
  localStageMuted?: boolean;
}): ResolvedStageAudioState {
  const { liveEffectOverrides, animationSettings, drawSettings, localStageMuted = false } = params;
  const gp = resolveGrandPrizeExperienceSettings(animationSettings);

  const masterEnabled =
    liveEffectOverrides?.masterAudioEnabled ?? drawSettings?.sound_enabled ?? true;
  const sfxEnabled = liveEffectOverrides?.sfxEnabled ?? true;
  const muted = Boolean(localStageMuted || liveEffectOverrides?.audioMuted);

  const rawVolumePct =
    liveEffectOverrides?.masterVolume ??
    (drawSettings?.sfx_volume !== undefined
      ? normalizePercentVolume(drawSettings.sfx_volume, gp.soundVolume)
      : gp.soundVolume);
  const volumePercent = normalizePercentVolume(rawVolumePct, 85);

  const grandPrizeAudioEnabled =
    liveEffectOverrides?.grandPrizeAudioEnabled ?? gp.soundEnabled ?? true;

  return {
    masterEnabled,
    sfxEnabled,
    muted,
    volumeNormalized: volumePercent / 100,
    volumePercent,
    grandPrizeAudioEnabled,
    boxLandingSound: gp.boxLandingSound,
    boxOpeningSound: gp.boxOpeningSound,
    grandPrizeRevealSound: gp.grandPrizeRevealSound,
    winnerCelebrationSound: gp.winnerCelebrationSound,
  };
}

export function syncStageAudioMix(state: ResolvedStageAudioState, isPaused = false): void {
  soundEngine.syncMixConfig({
    masterEnabled: state.masterEnabled,
    sfxEnabled: state.sfxEnabled,
    muted: state.muted,
    masterVolume: state.volumeNormalized,
  });
  soundEngine.setPaused(Boolean(isPaused));
}

export function dispatchStageAudioCue(
  cue: StageAudioCueName,
  meta: StageAudioCueMeta | undefined,
  state: ResolvedStageAudioState
): void {
  // Always permit stop signals to clean up running loops immediately
  if (cue === 'box_charge_rumble_stop' || cue === 'spin_drum_roll_stop') {
    soundEngine.cueStageEvent(cue, meta);
    return;
  }

  if (!state.masterEnabled || !state.sfxEnabled || state.muted || state.volumeNormalized <= 0.001) {
    return;
  }

  const isGrand = Boolean(meta?.isGrand);
  if (isGrand) {
    if (!state.grandPrizeAudioEnabled) {
      return;
    }
    if (cue === 'box_landing' && !state.boxLandingSound) return;
    if (
      (cue === 'box_pop' ||
        cue === 'box_explosion' ||
        cue === 'box_seal_snap' ||
        cue === 'box_charge_rumble_start' ||
        cue === 'card_intake_whoosh' ||
        cue === 'card_out_whoosh') &&
      !state.boxOpeningSound
    ) {
      return;
    }
    if (
      (cue === 'number_reveal' ||
        cue === 'spin_drum_roll_start' ||
        cue === 'digit_lock' ||
        cue === 'spin_tick') &&
      !state.grandPrizeRevealSound
    ) {
      return;
    }
    if (
      (cue === 'winner_fanfare' || cue === 'grand_winner_fanfare' || cue === 'confetti_pop') &&
      !state.winnerCelebrationSound
    ) {
      return;
    }
  }

  soundEngine.cueStageEvent(cue, meta);
}
