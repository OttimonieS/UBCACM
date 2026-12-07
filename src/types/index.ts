/**
 * BCA × CitraLand Marathon — Grand Bib Draw Core Domain Types
 */

export type EligibilityStatus = 'eligible' | 'ineligible' | 'disqualified';

export interface Participant {
  id: string;
  bib_number: string; // Strictly string to preserve leading zeros e.g. "000969"
  full_name: string;
  category: string;
  eligibility_status: EligibilityStatus;
  created_at: string;
  updated_at: string;
}

export type DefaultPrizeTier = 'lucky' | 'special' | 'main' | 'grand';
export type PrizeTier = string;

export type PrizeTierTone = 'gold' | 'blue' | 'teal' | 'neutral';

export interface PrizeTierDefinition {
  id: string;
  code: string;
  label: string;
  badge_tone: PrizeTierTone;
  description: string;
  display_order: number;
  is_active: boolean;
  prize_count?: number;
  draw_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface PrizeTierInput {
  code?: string;
  label: string;
  badge_tone?: PrizeTierTone;
  description?: string;
  display_order?: number;
  is_active?: boolean;
  update_prizes?: boolean;
}

export type PrizeShowcaseStatus = 'active' | 'disabled' | 'archived';

export type ImageFitMode = 'contain' | 'cover' | 'custom';

export interface PrizeImageTrimRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PrizeImageSettings {
  fit: ImageFitMode;
  scale: number; // 50 to 200 (default 100)
  positionX: number; // 0 to 100 (default 50)
  positionY: number; // 0 to 100 (default 50)
  background: string; // 'transparent', '#07111f', '#0f172a', '#ffffff', or custom hex
  autoTrimTransparent?: boolean;
  trimRect?: PrizeImageTrimRect;
}

export const DEFAULT_PRIZE_IMAGE_SETTINGS: PrizeImageSettings = {
  fit: 'contain',
  scale: 100,
  positionX: 50,
  positionY: 50,
  background: 'transparent',
  autoTrimTransparent: false,
};

export interface Prize {
  id: string;
  name: string;
  description: string;
  image_path?: string;
  image_settings?: PrizeImageSettings;
  prize_tier: PrizeTier;
  tier?: PrizeTier;
  quantity: number;
  remaining_quantity: number;
  display_order: number;
  animation_style?: string;
  status?: PrizeShowcaseStatus;
  created_at: string;
  updated_at?: string;
}

export type PrizeDeleteOutcome = 'deleted' | 'archived';

export interface PrizeDeleteResult {
  outcome: PrizeDeleteOutcome;
  prizeId: string;
  prizeName: string;
  preservedDrawsCount: number;
}

export type PrizeSyncState = 'synced' | 'synchronizing' | 'disconnected' | 'failed';

export interface PrizeProjectorSyncStatus {
  state: PrizeSyncState;
  localRevision: number;
  ackedRevision: number;
  ackedActiveCount: number | null;
  lastSyncedAt: number | null;
}

export type DrawStatus = 'pending_confirmation' | 'confirmed' | 'invalidated';

export type WinnerCallStatus = 'pending_call' | 'called' | 'confirmed' | 'skipped';

export type WinnerReceiptStatus = 'pending' | 'draft' | 'issued' | 'handed_over';

export interface DrawRecord {
  id: string;
  prize_id: string;
  prize_name: string;
  prize_tier: PrizeTier;
  participant_id: string;
  bib_number_snapshot: string;
  bib_number?: string;
  participant_name_snapshot: string;
  participant_name?: string;
  category_snapshot: string;
  category?: string;
  candidate_pool_size: number;
  draw_status: DrawStatus;
  invalidation_reason?: string;
  call_status?: WinnerCallStatus;
  call_notes?: string;
  skip_reason?: string;
  called_at?: string;
  confirmed_at?: string;
  receipt_status?: WinnerReceiptStatus;
  receipt_id?: string;
  draw_batch_id?: string;
  batch_index?: number;
  batch_total?: number;
  drawn_at: string;
}

export type UserRole =
  | 'crm_operator'
  | 'receipt_officer'
  | 'overview_viewer'
  | 'SUPER_ADMIN';

export type PasswordStatus = 'set' | 'temporary' | 'reset_required';

export interface UserAccount {
  id: string;
  username: string;
  full_name: string;
  fullName?: string;
  role: UserRole;
  is_active: boolean;
  isActive?: boolean;
  must_change_password?: boolean;
  password_status?: PasswordStatus;
  password_changed_at?: string;
  token_version?: number;
  created_at: string;
  updated_at?: string;
  last_login_at?: string;
  lastLoginAt?: string;
}

export interface UserAccountInput {
  username: string;
  password?: string;
  full_name: string;
  fullName?: string;
  role: UserRole;
  is_active?: boolean;
  isActive?: boolean;
  must_change_password?: boolean;
}

export interface AuthSession {
  user: UserAccount;
  token: string;
  login_at: string;
}

export interface PrizeReceipt {
  id: string;
  receipt_number: string;
  draw_id: string;
  event_name: string;
  participant_name: string;
  bib_number: string;
  prize_name: string;
  prize_category: string;
  prize_tier?: string;
  recipient_id_card?: string;
  handover_date: string;
  recipient_signature?: string;
  authorized_staff: string;
  authorized_staff_signature?: string;
  status: WinnerReceiptStatus;
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface PrizeReceiptInput {
  draw_id: string;
  receipt_number?: string;
  event_name?: string;
  participant_name?: string;
  bib_number?: string;
  prize_name?: string;
  prize_category?: string;
  prize_tier?: string;
  recipient_id_card?: string;
  handover_date?: string;
  recipient_signature?: string;
  authorized_staff: string;
  authorized_staff_signature?: string;
  staff_signature?: string;
  status?: WinnerReceiptStatus;
  notes?: string;
}

export type RenderingQuality = 'performance' | 'balanced' | 'high';
export type ParticleDensityLevel = 'low' | 'medium' | 'high';
export type OrbitDirection = 'clockwise' | 'counterclockwise';
export type DigitRevealDirection = 'left-to-right' | 'right-to-left';
export type OrbitalDensityPreset =
  | 'performance'
  | 'balanced'
  | 'high'
  | 'ultra'
  | 'maximum'
  | 'auto';

export type GrandPrizeIntensityPreset = 'low' | 'medium' | 'high' | 'epic';

export type PresentationTimingTemplateId = 'door-prize' | 'grand-prize';

/**
 * Subset of DrawAnimationSettings controlled exclusively by Door Prize / Grand Prize
 * Presentation Timing Templates: only Orbit Nomor BIB + Penguncian Nomor fields.
 */
export type PresentationTimingTemplateFields = Pick<
  DrawAnimationSettings,
  | 'orbitDuration'
  | 'orbitSpeed'
  | 'orbitRadius'
  | 'orbitDirection'
  | 'bibCardDensity'
  | 'orbitalBibDensity'
  | 'convergenceDuration'
  | 'reelSpinDuration'
  | 'reelSpeed'
  | 'reelAcceleration'
  | 'reelDeceleration'
  | 'reelCardHeight'
  | 'cardTransitionDuration'
  | 'digitRevealInterval'
  | 'digitSpinDuration'
  | 'digitLockDuration'
  | 'revealDirection'
  | 'finalWinnerHoldDuration'
>;

export type DrawAnimationPresetId =
  | 'floating-bib-cards'
  | 'stadium-tornado'
  | 'bib-explosion'
  | 'hyperspace-tunnel'
  | 'roulette-orbit'
  | 'meteor-shower'
  | 'neon-pulse-arena'
  | 'golden-celebration'
  | 'bib-card-explosion';

/**
 * Dedicated Grand Prize Exclusive Cinematic Draw & Celebration Configuration
 * Kept strictly independent from Lucky Draw, Special Prize, and Main Prize settings.
 */
export interface GrandPrizeExperienceSettings {
  intensityPreset: GrandPrizeIntensityPreset;

  // A. Animation Settings
  enabled: boolean; // Enable / Disable Grand Prize exclusive animation (default true)
  boxEntranceDuration: number; // 0.4..3.0s (default 1.15)
  boxLandingBounceIntensity: number; // 0..100 % (default 85)
  boxIdleAnimationIntensity: number; // 0..100 % (default 85)
  boxOpeningAnimationDuration: number; // 0.4..4.0s (default 1.65)
  prizeRevealDuration: number; // 1.0..8.0s (default 4.5)
  winnerRevealTransitionSpeed: number; // 0.3..3.0s (default 0.95)
  enableCinematicZoom: boolean; // Enable / Disable cinematic zoom effects (default true)

  // B. Confetti Settings
  confettiEnabled: boolean; // Enable / Disable confetti (default true)
  confettiParticleQuantity: number; // 20..240 (default 160)
  confettiSize: number; // 50..200 % (default 115)
  confettiFallingSpeed: number; // 40..200 % (default 100)
  confettiSpreadIntensity: number; // 40..200 % (default 135)
  confettiRotationSpeed: number; // 25..250 % (default 120)
  celebrationWavesCount: number; // 1..6 waves (default 3)
  confettiWaveInterval: number; // 0.3..3.0s (default 0.85)
  confettiDuration: number; // 2.0..15.0s (default 6.5)
  enableContinuousAmbientParticles: boolean; // Enable / Disable continuous ambient particles (default true)

  // C. Particle and Lighting Settings
  goldenParticleQuantity: number; // 10..160 (default 90)
  sparkleIntensity: number; // 0..100 % (default 90)
  ambientGlowIntensity: number; // 0..100 % (default 92)
  goldenLightBurstIntensity: number; // 0..100 % (default 95)
  radialGlowSize: number; // 60..180 % (default 128)
  borderGlowIntensity: number; // 0..100 % (default 95)
  enableAnimatedLightSweeps: boolean; // Enable / Disable animated light sweeps (default true)
  enableBackgroundLightingEffects: boolean; // Enable / Disable background lighting effects (default true)

  // D. Color Customization
  primaryCelebrationColor: string; // default '#F5B942' (Royal Gold)
  secondaryCelebrationColor: string; // default '#FDE68A' (Champagne Gold)
  confettiColorPalette: string[]; // default ['#F5B942', '#FDE68A', '#FFFBEB', '#0068B5', '#25C6C0', '#1E3A8A']
  particleColorPalette: string[]; // default ['#F5B942', '#FDE68A', '#FFFFFF', '#38BDF8']
  glowColor: string; // default '#F5B942'
  winnerCardAccentColor: string; // default '#F5B942'

  // E. Celebration Timing
  initialCelebrationDuration: number; // 1.0..10.0s (default 3.8)
  confettiWaveTiming: number; // 0.2..3.0s (default 0.65)
  secondaryParticleTiming: number; // 0.3..5.0s (default 1.2)
  winnerCardIdleAnimationDuration: number; // 1.5..10.0s (default 4.5)
  autoTransitionToNextState: boolean; // default false
  autoTransitionDelaySeconds: number; // 3.0..30.0s (default 10.0)

  // F. Sound Effects
  soundEnabled: boolean; // Enable / Disable Grand Prize exclusive sound (default false)
  boxLandingSound: boolean; // Box landing sound (default true)
  boxOpeningSound: boolean; // Box opening sound (default true)
  grandPrizeRevealSound: boolean; // Grand Prize reveal sound (default true)
  winnerCelebrationSound: boolean; // Winner celebration sound (default true)
  soundVolume: number; // 0..100 % (default 80)
}

/**
 * Centralized Typed Animation Configuration Architecture
 * THE GRAND DRAW: ORBIT TO REVEAL
 */
export interface DrawAnimationSettings {
  // 0. Selectable Lucky Draw Animation Style Preset (Preset A 'floating-bib-cards' is default)
  animationPreset?: DrawAnimationPresetId;

  // 1. Orbit & Convergence Settings (Scenes 01 & 02)
  orbitDuration: number; // 4..20s (default 8)
  orbitSpeed: number; // 25..250% angular velocity multiplier (default 100)
  orbitRadius: number; // 360..820px semi-major orbital radius (default 640)
  orbitDirection: OrbitDirection; // 'clockwise' (default) | 'counterclockwise'
  bibCardDensity: number; // 16..240 orbiting bib cards (default 96)
  orbitalBibDensity?: OrbitalDensityPreset; // 'performance' (72) | 'balanced' (96) | 'high' (144) | 'ultra' (180) | 'maximum' (240)
  convergenceDuration: number; // 1..5s spiral into gift box (default 2)

  // 2. Vertical Gift Box Settings (Scene 03)
  prizePreviewHoldDuration?: number; // 0..15s (default 5.0) pre-draw prize preview hold duration (0 skips preview)
  boxShakeDuration: number; // 0.5..5s (default 2)
  boxShakeIntensity: number; // 0..100 % (default 65)
  boxOpeningDuration: number; // 0.3..4s vertical lid lift (default 1.2)
  boxLightIntensity: number; // 0..100 % seam & cavity golden glow (default 80)

  // 3. Vertical Three-Card Reel Settings (Scene 04)
  reelSpinDuration: number; // 3..15s (default 7)
  reelSpeed: number; // 400..2800 px/s vertical scroll velocity (default 1350)
  reelAcceleration: number; // 0.2..4s ramp-up duration (default 1.0)
  reelDeceleration: number; // 0.5..6s smooth mechanical settle (default 2.6)
  reelCardHeight: number; // 128..184px card height within safe 3-card bounds (default 148)
  cardTransitionDuration: number; // 0.15..1.5s emergence & flank fade (default 0.45)
  visibleCards: 3; // Strictly fixed at 3 (PREVIOUS, ACTIVE, NEXT) — never mutable

  // 4. Individual Digit Reveal Settings (Scene 05)
  digitRevealInterval: number; // 150..1000ms stagger between digits (default 350)
  digitSpinDuration: number; // 0.4..3.5s initial odometer spin before Digit 1 locks (default 1.1)
  digitLockDuration: number; // 0.15..1.2s per-digit lock detent & final beat (default 0.35)
  revealDirection: DigitRevealDirection; // 'left-to-right' (default) | 'right-to-left'
  finalWinnerHoldDuration: number; // 2..10s post-reveal hold window (default 4)

  // 5. Final Winner Reveal & 4K Quality Settings (Scene 06)
  winnerCardEntranceDuration: number; // 0.2..3s active card hero expansion (default 0.85)
  spotlightTransitionDuration: number; // 0.2..4s backdrop dim & golden spotlight bloom (default 1.2)
  goldParticleIntensity: number; // 0..100 % celebration gold particles (default 65)
  celebrationDuration: number; // 1..10s celebration particle duration (default 3.5)
  transitionDuration: number; // 0.2..3s stage entrance / next-draw reset (default 0.8)

  renderingQuality: RenderingQuality; // default "balanced"
  particleDensity: ParticleDensityLevel; // default "medium"
  enableAtmosphericParticles: boolean; // default true

  // 6. Welcome Screen — 3D Elliptical Prize Orbit Settings
  prizeOrbitSpeed: number; // 25..250 % orbit speed multiplier (default 100)
  prizeOrbitTransitionDuration: number; // 0.6..5s transition between prizes (default 1.8)
  prizeFrontHoldDuration: number; // 0.5..8s stationary front-card hold (default 2)
  prizeFrontScale: number; // 0.85..1.2x foreground card scale (default 1.0)
  prizeBackScale: number; // 0.5..0.95x background card scale (default 0.75)
  prizeOrbitWidth: number; // 240..520px ellipse horizontal width (default 380)
  prizeOrbitHeight: number; // 110..280px ellipse vertical height (default 200)

  // 6B. Grand Prize Spotlight Animation Settings (3D Prize Orbit)
  enableGrandPrizeAnimation: boolean; // Enable special Grand Prize spotlight moment (default true)
  grandPrizeHoldDuration: number; // 1.5..10s extended Grand Prize front hold (default 4)
  grandPrizeScaleMultiplier: number; // 1.0..1.35x extra foreground scale multiplier (default 1.15)
  grandSpotlightIntensity: number; // 0..100 % golden spotlight intensity behind Grand Prize (default 85)
  grandRingIntensity: number; // 0..100 % concentric golden orbit rings intensity (default 75)
  grandParticleIntensity: number; // 0..100 % restrained golden particle accent intensity (default 70)
  grandCardEntranceDuration: number; // 0.25..2.5s physical 3D foreground entrance duration (default 0.75)
  grandLightSweepDuration: number; // 0.3..2.5s one-shot golden light sweep duration (default 0.9)
  grandPrizeExitDuration: number; // 0.25..2.5s smooth spotlight fade & scale return duration (default 0.7)

  // 7. Presentation Settings — Welcome Description
  tagline: string; // Supporting description (default "Every runner has a chance. Official BCA × CitraLand Marathon Draw.")
  showTagline: boolean; // Whether supporting description is visible (default true)

  // 8. Presentation Settings — Welcome Slideshow (Brand Welcome <-> Orbital Prize Showcase <-> Prize & Winner Overview)
  slideshowEnabled: boolean; // Enable automatic multi-page slideshow (default true)
  slideshowPage2Duration: number; // 10..20s duration for Today's Prizes (default 15)
  slideshowBrandWelcomeDuration: number; // 10..20s duration for PAGE_1_MARATHON_BRAND_WELCOME (default 15)
  slideshowOrbitalShowcaseDuration: number; // 10..20s duration for PAGE_2_ORBITAL_PRIZE_SHOWCASE (default 15)
  slideshowOverviewDuration: number; // 8..60s duration for PAGE_3_PRIZE_WINNER_OVERVIEW (default 20)
  slideshowOverviewTablePageDuration: number; // 4..20s auto-pagination interval inside Prize & Winner Overview (default 8)
  slideshowTransitionStyle: SlideshowTransitionStyle; // 'fade' (default) | 'slide' | 'zoom'
  slideshowTransitionDuration: number; // 0.4..3.0s transition duration (default 1.2)
  slideshowPageOrder: SlideshowPageOrder; // 'brand-welcome-orbital' (default) | 'overview-brand-orbital' | 'brand-overview-orbital' | 'prizes-brand-welcome'
  slideshowEnablePage2: boolean; // Enable Today's Prizes slide (default true)
  slideshowEnableBrandWelcome: boolean; // Enable PAGE_1_MARATHON_BRAND_WELCOME (default true)
  slideshowEnableOrbitalShowcase: boolean; // Enable PAGE_2_ORBITAL_PRIZE_SHOWCASE (default true)
  slideshowEnableOverview: boolean; // Enable PAGE_3_PRIZE_WINNER_OVERVIEW (default true)

  // 9. Exclusive Grand Prize Experience Settings (Independent from standard prize tiers)
  grandPrizeExperience?: GrandPrizeExperienceSettings;
}

export type SlideshowTransitionStyle = 'fade' | 'slide' | 'zoom';
export type SlideshowPageOrder =
  | 'brand-welcome-orbital'
  | 'overview-brand-orbital'
  | 'brand-overview-orbital'
  | 'prizes-brand-welcome';
export type WelcomeSlideId =
  | 'brand-welcome'
  | 'orbital-prize-showcase'
  | 'prize-winner-overview'
  | 'prizes';
export const PAGE_1_MARATHON_BRAND_WELCOME = 'PAGE_1_MARATHON_BRAND_WELCOME' as const;
export const PAGE_2_ORBITAL_PRIZE_SHOWCASE = 'PAGE_2_ORBITAL_PRIZE_SHOWCASE' as const;
export const PAGE_3_PRIZE_WINNER_OVERVIEW = 'PAGE_3_PRIZE_WINNER_OVERVIEW' as const;

export interface StageBrandingSettings {
  tagline: string;
  showTagline: boolean;
}

export type ProjectorConnectionState =
  | 'connected'
  | 'launching'
  | 'disconnected'
  | 'closing'
  | 'error';

export interface ProjectorMonitorInfo {
  index: number;
  id: string;
  name: string;
  width: number;
  height: number;
  x: number;
  y: number;
  scaleFactor: number;
  isPrimary: boolean;
}

export interface DrawSettings {
  id: string;
  event_name: string;
  event_subtitle: string;
  event_logo_url?: string;
  allow_multiple_wins: boolean;
  animation_duration_seconds: number;
  countdown_seconds: number;
  accent_color: string;
  sound_enabled: boolean;
  bgm_volume: number;
  sfx_volume: number;
  animation_config_json?: string;
  animation_settings?: DrawAnimationSettings;
}

export interface AuditLog {
  id: string;
  action: string;
  entity_type: string;
  entity_id?: string;
  details: string;
  actor_username?: string;
  actor_role?: string;
  client_ip?: string;
  previous_value?: string;
  new_value?: string;
  result?: 'success' | 'denied' | 'failed';
  created_at: string;
}

/**
 * Canonical Presentation State Machine States
 * Sequence:
 * WELCOME -> DRAW_PREPARATION -> READY -> COUNTDOWN -> BOX_ANIMATION
 * -> NUMBER_SELECTION -> BOX_REVEAL -> WINNER_REVEAL -> WINNER_CONFIRMED -> NEXT_DRAW
 */
export type CanonicalStageScene =
  | 'WELCOME'
  | 'DRAW_PREPARATION'
  | 'READY'
  | 'COUNTDOWN'
  | 'BOX_ANIMATION'
  | 'NUMBER_SELECTION'
  | 'BOX_REVEAL'
  | 'WINNER_REVEAL'
  | 'WINNER_CONFIRMED'
  | 'NEXT_DRAW'
  | 'FINAL_CELEBRATION';

export type LegacyStageScene =
  | 'STANDBY'
  | 'OPENING'
  | 'PRIZE_REVEAL'
  | 'DRAWING'
  | 'REVEAL'
  | 'WINNER_CONFIRMATION';

export type StageScene = CanonicalStageScene | LegacyStageScene;

export interface WinningCandidate {
  drawId: string;
  bibNumber: string;
  participantName: string;
  category: string;
  prizeName: string;
  prizeTier: string;
  batchId?: string;
  batchIndex?: number;
  batchTotal?: number;
  drawStatus?: DrawStatus;
}

export interface StageSyncPayload {
  scene: CanonicalStageScene;
  sessionId: string;
  sequenceId: number;
  prize: Prize | null;
  upcomingPrize?: Prize | null;
  poolSize: number;
  countdown: number;
  drawNumber: number;
  totalDrawsForPrize: number;
  completedDrawsForPrize: number;
  winner: WinningCandidate | null;
  winners?: WinningCandidate[];
  multiWinnersQueue?: WinningCandidate[];
  currentMultiWinnerIndex?: number;
  totalMultiWinners?: number;
  sampleBibs?: string[];
  /**
   * Frozen animation configuration snapshot captured when a draw starts,
   * ensuring mid-draw CRM edits never corrupt an active animation.
   */
  animationSettingsSnapshot?: DrawAnimationSettings;
  isPreviewSimulation?: boolean;
  /**
   * Interactive Presentation Gift Box Action
   * 'open': cinematic opening
   * 'reset': restore closed state
   * 'preview': play opening preview
   */
  boxPresentationAction?: 'open' | 'reset' | 'preview' | null;
  boxPresentationNonce?: number;
  /**
   * Active slide for the Welcome Screen Slideshow ('brand-welcome' | 'orbital-prize-showcase' | 'prizes')
   */
  activeWelcomeSlide?: WelcomeSlideId | null;
  slideshowManualNonce?: number;
  /**
   * Optional prize tier/grouping filter for the 3D Orbital Prize Showcase.
   * null / '' / 'all' displays all active prizes; any tier code shows only that group.
   */
  orbitalShowcaseTierFilter?: string | null;
  isPaused?: boolean;
  celebrationAction?: StageCelebrationAction;
  celebrationNonce?: number;
  celebrationOrigin?: { x: number; y: number } | null;
  celebrationIsGrand?: boolean;
  replayNonce?: number;
  orchestratorState?: DrawOrchestratorState;
  liveEffectOverrides?: StageLiveEffectOverrides;
  timestamp: number;
}

export type DrawOrchestratorState =
  | 'IDLE'
  | 'PREPARING'
  | 'PRIZE_PREVIEW'
  | 'PRIZE_SHOWCASE'
  | 'BOX_ENTRANCE'
  | 'BOX_IDLE'
  | 'BOX_OPENING'
  | 'NUMBER_ROLLING'
  | 'WINNER_REVEAL'
  | 'CELEBRATION'
  | 'WINNER_IDLE'
  | 'COMPLETED'
  | 'PAUSED'
  | 'ERROR';

export type DrawShowTimelineStepId =
  | 'PREPARE'
  | 'PRIZE_SHOWCASE'
  | 'BOX_ENTRANCE'
  | 'BOX_OPENING'
  | 'NUMBER_ROLLING'
  | 'WINNER_REVEAL'
  | 'CELEBRATION'
  | 'COMPLETED';

export type StageCelebrationAction =
  | 'confetti'
  | 'grand-celebration'
  | 'reset-celebration'
  | 'replay-reveal'
  | 'replay-number'
  | 'replay-prize-showcase'
  | 'replay-box-entrance'
  | 'replay-box-opening'
  | 'final-ceremony-entrance'
  | null;

export interface StageLiveEffectOverrides {
  enableAmbientParticles?: boolean;
  enableCardGlow?: boolean;
  enableLightSweep?: boolean;
  audioMuted?: boolean;
  masterAudioEnabled?: boolean;
  masterVolume?: number;
  sfxEnabled?: boolean;
  grandPrizeAudioEnabled?: boolean;
}

export interface StageSyncState {
  currentScene: StageScene;
  activePrizeId: string | null;
  activePrize: Prize | null;
  poolSize: number;
  currentCountdown: number;
  pendingWinner: WinningCandidate | null;
  settings: DrawSettings;
  timestamp: number;
}

export interface MonitorInfo {
  name?: string;
  width: number;
  height: number;
  isPrimary: boolean;
}

export type OperatorRoute =
  | '/login'
  | '/system-admin'
  | '/operator/dashboard'
  | '/operator/control-room'
  | '/operator/participants'
  | '/operator/prizes'
  | '/operator/prize-selection'
  | '/operator/draw'
  | '/operator/winners'
  | '/operator/settings'
  | '/operator/display'
  | '/operator/users'
  | '/receipt-desk'
  | '/overview-board'
  | '/stage';

export type StageAudioCueName =
  | 'countdown'
  | 'prize_whoosh'
  | 'box_landing'
  | 'card_intake_whoosh'
  | 'box_seal_snap'
  | 'box_charge_rumble_start'
  | 'box_charge_rumble_stop'
  | 'box_pop'
  | 'box_explosion'
  | 'card_out_whoosh'
  | 'spin_tick'
  | 'spin_drum_roll_start'
  | 'spin_drum_roll_stop'
  | 'digit_lock'
  | 'number_reveal'
  | 'winner_fanfare'
  | 'grand_winner_fanfare'
  | 'confetti_pop';

export interface StageAudioCueMeta {
  countdownNumber?: number;
  durationSec?: number;
  isGrand?: boolean;
  isMulti?: boolean;
  isFocusing?: boolean;
  columnIndex?: number;
  totalColumns?: number;
  withLockAccent?: boolean;
}
