import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import confetti from 'canvas-confetti';
import {
  Trophy,
  Sparkles,
  Flame,
  ArrowLeft,
  CheckCircle,
  Users,
  ShieldCheck,
  Compass,
} from 'lucide-react';
import type { StageScene, Prize, DrawRecord, WinningCandidate } from '@/types';
import { RunningTrackBackground } from '@/components/common/RunningTrackBackground';
import { PrizeShowcase } from './PrizeShowcase';
import { DigitalNumberMatrix } from './DigitalNumberMatrix';
import { getPrizeTierConfig, DEFAULT_DRAW_SETTINGS } from '@/constants/theme';
import { soundEngine } from '@/services/audio';

interface CinematicStageEngineProps {
  currentScene: StageScene;
  activePrize: Prize | null;
  poolSize: number;
  countdown: number;
  winner: WinningCandidate | null;
  onBackToDashboard?: () => void;
  allConfirmedWinners?: DrawRecord[];
}

export const CinematicStageEngine: React.FC<CinematicStageEngineProps> = ({
  currentScene,
  activePrize,
  poolSize,
  countdown,
  winner,
  onBackToDashboard,
  allConfirmedWinners = [],
}) => {
  const [isHoveringControls, setIsHoveringControls] = useState(false);

  // Animation Refs
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const revealBibRef = useRef<HTMLDivElement | null>(null);
  const revealNameRef = useRef<HTMLHeadingElement | null>(null);
  const countdownRingRef = useRef<SVGCircleElement | null>(null);
  const prizeCardRef = useRef<HTMLDivElement | null>(null);

  // Default fallback prize if none provided
  const displayPrize: Prize = activePrize || {
    id: 'p-default',
    name: 'World Major Marathon Tour & Trophy',
    description: 'All-inclusive VIP race registration, luxury flights, and official championship trophy',
    prize_tier: 'grand',
    quantity: 1,
    remaining_quantity: 1,
    display_order: 0,
    created_at: new Date().toISOString(),
  };

  const tierConfig = getPrizeTierConfig(displayPrize.prize_tier);

  // GSAP Animations on Scene Change
  useEffect(() => {
    // 1. REVEAL / WINNER CONFIRMATION
    if (currentScene === 'REVEAL' || currentScene === 'WINNER_CONFIRMATION') {
      try {
        // Multi-stage confetti celebration
        confetti({
          particleCount: 180,
          spread: 130,
          origin: { y: 0.55 },
          colors: ['#ffd700', '#d4af37', '#ffffff', '#fed22d', '#fff0a3'],
          disableForReducedMotion: false,
        });

        setTimeout(() => {
          confetti({
            particleCount: 80,
            angle: 60,
            spread: 80,
            origin: { x: 0.1, y: 0.65 },
            colors: ['#ffd700', '#ffffff', '#fed22d'],
          });
          confetti({
            particleCount: 80,
            angle: 120,
            spread: 80,
            origin: { x: 0.9, y: 0.65 },
            colors: ['#ffd700', '#ffffff', '#fed22d'],
          });
        }, 350);
      } catch {
        // Fallback
      }

      // Massive Bib Zoom
      if (revealBibRef.current) {
        gsap.fromTo(
          revealBibRef.current,
          { scale: 0.2, opacity: 0, filter: 'blur(30px)' },
          { scale: 1, opacity: 1, filter: 'blur(0px)', duration: 1.1, ease: 'power4.out' }
        );
      }

      if (revealNameRef.current) {
        gsap.fromTo(
          revealNameRef.current,
          { opacity: 0, y: 40 },
          { opacity: 1, y: 0, duration: 1.0, delay: 0.45, ease: 'power2.out' }
        );
      }
    }

    // 2. COUNTDOWN
    if (currentScene === 'COUNTDOWN' && countdownRingRef.current) {
      gsap.fromTo(
        countdownRingRef.current,
        { strokeDashoffset: 628 },
        { strokeDashoffset: 0, duration: 0.85, ease: 'power2.inOut' }
      );
    }

    // 3. PRIZE REVEAL
    if (currentScene === 'PRIZE_REVEAL' && prizeCardRef.current) {
      gsap.fromTo(
        prizeCardRef.current,
        { opacity: 0, scale: 0.85, y: 50 },
        { opacity: 1, scale: 1, y: 0, duration: 1.2, ease: 'back.out(1.4)' }
      );
    }
  }, [currentScene, countdown]);

  return (
    <div
      ref={stageContainerRef}
      className="relative w-screen h-screen overflow-hidden bg-[#040508] select-none flex flex-col justify-between"
      onMouseEnter={() => setIsHoveringControls(true)}
      onMouseLeave={() => setIsHoveringControls(false)}
    >
      {/* 3-LAYER ARCHITECTURE */}

      {/* LAYER 1: BACKGROUND (Volumetric Stadium Searchlights, Dual Particles, Tartan Track) */}
      <RunningTrackBackground
        glowIntensity={currentScene === 'DRAWING' || currentScene === 'REVEAL' ? 1.7 : 1.2}
        showSpotlight={true}
        isAccelerating={currentScene === 'DRAWING'}
      />

      {/* Discreet Operator Floating Controls (Visible on hover at top-left) */}
      {onBackToDashboard && (
        <div
          className={`absolute top-4 left-4 z-50 transition-opacity duration-300 ${
            isHoveringControls ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <button
            onClick={() => {
              soundEngine.playClick();
              onBackToDashboard();
            }}
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-[#0e121d]/90 backdrop-blur-md border border-[#2b354c] text-neutral-300 hover:text-white text-xs shadow-xl hover:border-[#d4af37]/60 transition-all"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#ffd54f]" />
            <span>Return to Operator Dashboard</span>
          </button>
        </div>
      )}

      {/* LAYER 3: FOREGROUND (Stage Header & Event Identity) */}
      <header className="relative z-30 w-full pt-6 px-10 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-3 h-3 rounded-full bg-[#d4af37] shadow-[0_0_15px_#fed22d] animate-ping" />
          <span className="font-mono text-xs tracking-[0.3em] uppercase text-[#ffd54f] font-bold">
            MARATHON GRAND ARENA
          </span>
          <span className="hidden sm:inline-block text-[10px] font-mono px-2 py-0.5 rounded bg-[#161c2a] text-neutral-400 border border-[#27324c]">
            LIVE 4K PRODUCTION
          </span>
        </div>

        <div className="flex items-center gap-4 text-xs font-mono text-neutral-400 uppercase tracking-widest">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-amber-500 animate-pulse" />
            <span>ANNUAL CHAMPIONSHIP GALA</span>
          </div>
          <div className="hidden md:flex items-center gap-1.5 text-emerald-400/90 bg-[#0d121c] px-3 py-1 rounded-full border border-emerald-500/30">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span className="text-[10px]">CSPRNG FAIRNESS LOCKED</span>
          </div>
        </div>
      </header>

      {/* LAYER 2 & 3: MIDGROUND & FOREGROUND PRESENTATION ARENA */}
      <main className="relative z-20 flex-1 flex flex-col items-center justify-center text-center px-6 max-w-7xl mx-auto w-full">
        {/* ======================================================== */}
        {/* STATE A: IDLE / STANDBY & PRIZE INTRO                    */}
        {/* ======================================================== */}
        {(currentScene === 'STANDBY' || currentScene === 'OPENING') && (
          <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-center max-w-6xl mx-auto py-2">
            {/* Left Column: Event Crest & Live Arena Telemetry */}
            <div className="lg:col-span-6 text-left space-y-5">
              <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#121624]/90 border border-[#d4af37]/40 shadow-inner">
                <Sparkles className="w-3.5 h-3.5 text-[#ffd54f]" />
                <span className="text-xs font-mono font-bold tracking-[0.2em] text-[#fed22d] uppercase">
                  {DEFAULT_DRAW_SETTINGS.event_subtitle}
                </span>
              </div>

              <div className="space-y-2">
                <h1 className="text-5xl sm:text-6xl md:text-7xl font-serif font-black tracking-wide text-gold-gradient drop-shadow-[0_15px_30px_rgba(0,0,0,0.95)] leading-tight">
                  {DEFAULT_DRAW_SETTINGS.event_name}
                </h1>
                <p className="text-sm sm:text-base text-neutral-300 font-sans font-light leading-relaxed max-w-xl">
                  Official live random selection ceremony. Celebrating athletes, finishers, and champions across all marathon divisions.
                </p>
              </div>

              {/* Arena Status & Candidate Telemetry Capsules */}
              <div className="grid grid-cols-2 gap-3 pt-2">
                <div className="p-3.5 rounded-2xl bg-[#0c101a]/90 backdrop-blur-md border border-[#232b40] flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-[#141a29] border border-[#2b354e] text-[#fed22d]">
                    <Users className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[10px] font-mono text-neutral-400 uppercase tracking-widest block">
                      ELIGIBLE RUNNERS
                    </span>
                    <span className="text-xl font-mono font-bold text-white">
                      {poolSize > 0 ? `${poolSize.toLocaleString()} Verified` : '1,000+ Athletes'}
                    </span>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-[#0c101a]/90 backdrop-blur-md border border-[#232b40] flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-[#141a29] border border-[#2b354e] text-emerald-400">
                    <Trophy className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[10px] font-mono text-neutral-400 uppercase tracking-widest block">
                      CEREMONY STATUS
                    </span>
                    <span className="text-base font-serif font-bold text-emerald-400 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      STAGE READY
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Featured Active Prize Showcase with Floating Product Visual */}
            <div className="lg:col-span-6 flex flex-col items-center justify-center">
              <div className="text-[10px] font-mono uppercase tracking-[0.25em] text-[#fed22d] mb-3 flex items-center gap-2">
                <Compass className="w-3.5 h-3.5 text-[#ffd54f]" />
                <span>UPCOMING PRIZE CATEGORY</span>
              </div>
              <PrizeShowcase prize={displayPrize} size="standard" showDetails={true} />
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* STATE B: PRIZE REVEAL                                    */}
        {/* ======================================================== */}
        {currentScene === 'PRIZE_REVEAL' && (
          <div ref={prizeCardRef} className="space-y-6 max-w-3xl mx-auto py-4">
            <span
              className={`text-xs font-mono tracking-widest uppercase px-5 py-1.5 rounded-full border ${tierConfig.badgeClass} shadow-lg`}
            >
              OFFICIAL DRAW SELECTION • {tierConfig.label}
            </span>

            {/* High-Fidelity Prize Product Showcase */}
            <PrizeShowcase prize={displayPrize} size="large" showDetails={true} />

            <div className="inline-flex items-center gap-3 px-6 py-2 rounded-full bg-[#121624]/90 border border-[#2b354d] text-xs font-mono text-[#ffd54f] shadow-md">
              <Users className="w-4 h-4 text-[#ffd54f]" />
              <span>Scanning Candidate Pool: {poolSize.toLocaleString()} Verified Marathon Runners</span>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* STATE C: LIVE 3-2-1 SUSPENSE COUNTDOWN                   */}
        {/* ======================================================== */}
        {currentScene === 'COUNTDOWN' && (
          <div className="flex flex-col items-center justify-center space-y-6 py-6">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#141926]/90 border border-[#d4af37]/50 text-xs font-mono text-[#ffd54f] uppercase tracking-widest">
              <Flame className="w-3.5 h-3.5 text-amber-500" />
              <span>DRAW COMMENCING FOR: {displayPrize.name}</span>
            </div>

            {/* Giant Circular Radial Sports Chronometer */}
            <div className="relative w-64 h-64 sm:w-80 sm:h-80 flex items-center justify-center">
              <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 220 220">
                {/* Background Ring */}
                <circle cx="110" cy="110" r="95" stroke="#1a2234" strokeWidth="6" fill="none" />
                {/* Animated Gold Progress Ring */}
                <circle
                  ref={countdownRingRef}
                  cx="110"
                  cy="110"
                  r="95"
                  stroke="url(#countdownGold)"
                  strokeWidth="8"
                  fill="none"
                  strokeDasharray="597"
                  strokeDashoffset="0"
                  strokeLinecap="round"
                />
                <defs>
                  <linearGradient id="countdownGold" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#ffd700" />
                    <stop offset="100%" stopColor="#d4af37" />
                  </linearGradient>
                </defs>
              </svg>

              {/* Countdown Digits in massive typography */}
              <div className="relative z-10 text-8xl sm:text-9xl font-serif font-black text-gold-gradient drop-shadow-[0_0_50px_rgba(254,210,45,0.8)] animate-pulse">
                {countdown}
              </div>
            </div>

            <p className="text-sm font-mono text-neutral-300 tracking-[0.25em] uppercase">
              SYNCHRONIZING ARENA RANDOMIZATION
            </p>
          </div>
        )}

        {/* ======================================================== */}
        {/* STATE D: DRAWING (FUTURISTIC DIGITAL NUMBER ARENA)       */}
        {/* ======================================================== */}
        {currentScene === 'DRAWING' && (
          <div className="w-full max-w-5xl mx-auto space-y-6 py-2">
            {/* Top Prize Badge */}
            <div className="inline-flex items-center gap-3 px-5 py-2 rounded-full bg-[#121624]/90 border border-[#2b354d] text-xs font-mono text-neutral-200">
              <span className="text-[10px] uppercase font-bold text-[#ffd54f]">NOW DRAWING:</span>
              <span className="font-serif font-bold text-white text-sm">{displayPrize.name}</span>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
            </div>

            {/* Midground 5-Column Streaming Digital Number Tunnel */}
            <DigitalNumberMatrix isAccelerating={true} poolSize={poolSize} />

            {/* Stage Telemetry */}
            <div className="flex items-center justify-center gap-8 text-xs font-mono text-neutral-400">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>OS CSPRNG GENERATING HIGH-ENTROPY WINNER</span>
              </div>
              <div className="hidden sm:block text-neutral-600">•</div>
              <div className="hidden sm:block">ZERO BIAS GUARANTEE</div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* STATE E & F: THE GRAND REVEAL & WINNER CONFIRMATION      */}
        {/* ======================================================== */}
        {(currentScene === 'REVEAL' || currentScene === 'WINNER_CONFIRMATION') && winner && (
          <div className="w-full max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center py-2">
            {/* Left: Prize Showcase */}
            <div className="lg:col-span-4 flex flex-col items-center">
              <span className="text-[10px] font-mono uppercase tracking-[0.25em] text-[#fed22d] mb-2 font-bold">
                AWARDED PRIZE
              </span>
              <PrizeShowcase prize={displayPrize} size="compact" showDetails={false} />
              <div className="mt-3 text-center">
                <h4 className="font-serif font-bold text-white text-base">{winner.prizeName}</h4>
                <span
                  className={`text-[9px] font-mono tracking-widest uppercase px-2 py-0.5 rounded-full border mt-1 inline-block ${tierConfig.badgeClass}`}
                >
                  {winner.prizeTier}
                </span>
              </div>
            </div>

            {/* Right: Massive Winning Bib & Winner Announcement */}
            <div className="lg:col-span-8 space-y-6 text-center lg:text-left">
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-950/80 border border-emerald-500/60 shadow-[0_0_25px_rgba(16,185,129,0.25)]">
                <CheckCircle className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-mono font-bold tracking-[0.2em] text-emerald-300 uppercase">
                  {winner.batchTotal && winner.batchTotal > 1
                    ? `WINNER ${String(winner.batchIndex || 1).padStart(2, '0')} OF ${String(winner.batchTotal).padStart(2, '0')}`
                    : currentScene === 'WINNER_CONFIRMATION'
                    ? 'VERIFIED & RECORDED CHAMPION'
                    : 'OFFICIAL DRAW SELECTION'}
                </span>
              </div>

              {/* Massive Winning Bib Number (Readable from 50+ feet away!) */}
              <div
                ref={revealBibRef}
                className="text-8xl sm:text-[11rem] md:text-[13rem] font-mono font-black text-gold-gradient tracking-widest leading-none drop-shadow-[0_0_80px_rgba(254,210,45,0.9)]"
              >
                #{winner.bibNumber}
              </div>

              {/* Winner Name & Division */}
              <div className="space-y-2">
                <h2
                  ref={revealNameRef}
                  className="text-4xl sm:text-6xl md:text-7xl font-serif font-black text-white tracking-wide drop-shadow-[0_10px_25px_rgba(0,0,0,0.9)]"
                >
                  {winner.participantName}
                </h2>
                <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3 font-mono text-sm sm:text-base text-neutral-300">
                  <span className="px-3 py-1 rounded-lg bg-[#141926] border border-[#27324c]">
                    Race Division: {winner.category}
                  </span>
                  <span className="text-neutral-500">•</span>
                  <span className="text-[#ffd54f]">Selected from {poolSize.toLocaleString()} Runners</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* SCENE 07: FINAL CHAMPIONSHIP CELEBRATION                 */}
        {/* ======================================================== */}
        {currentScene === 'FINAL_CELEBRATION' && (
          <div className="space-y-6 max-w-5xl mx-auto py-2">
            <div className="w-20 h-20 mx-auto rounded-full bg-gradient-to-tr from-[#996515] via-[#ffd700] to-[#d4af37] p-[2px] shadow-[0_0_50px_rgba(212,175,55,0.5)]">
              <div className="w-full h-full rounded-full bg-[#080a10] flex items-center justify-center">
                <Trophy className="w-10 h-10 text-[#fed22d]" />
              </div>
            </div>

            <div className="space-y-2">
              <h2 className="text-4xl sm:text-6xl font-serif font-black text-gold-gradient tracking-wide">
                CONGRATULATIONS TO ALL CHAMPIONS
              </h2>
              <p className="text-xs sm:text-sm font-mono text-neutral-400 tracking-widest uppercase">
                OFFICIAL GRAND BIB DRAW MARATHON CEREMONY COMPLETED
              </p>
            </div>

            {/* Honor Roll of Confirmed Winners */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 pt-4 max-h-[48vh] overflow-y-auto pr-2">
              {allConfirmedWinners.map((w) => (
                <div
                  key={w.id}
                  className="p-4 rounded-2xl bg-[#0f1422]/90 backdrop-blur-md border border-[#26314c] text-left hover:border-[#d4af37]/50 transition-all"
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-mono font-black text-base text-[#ffd54f]">
                      #{w.bib_number_snapshot}
                    </span>
                    <span className="text-[9px] font-mono uppercase px-2 py-0.5 rounded bg-[#192236] text-neutral-300">
                      {w.prize_tier}
                    </span>
                  </div>
                  <div className="font-serif font-bold text-white text-sm truncate">
                    {w.participant_name_snapshot}
                  </div>
                  <div className="text-[11px] text-neutral-400 truncate mt-0.5">
                    {w.prize_name}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* LAYER 3: FOREGROUND (Stage Footer Telemetry) */}
      <footer className="relative z-30 w-full pb-6 px-10 flex items-center justify-between text-neutral-400 font-mono text-[11px]">
        <div className="flex items-center gap-3">
          <span className="text-[#ffd54f]">GRAND BIB DRAW</span>
          <span className="text-neutral-600">|</span>
          <span>OFFLINE SECURE PRODUCTION</span>
        </div>
        <div className="tracking-widest flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400" />
          <span>OFFICIAL STADIUM OUTPUT</span>
        </div>
      </footer>
    </div>
  );
};
