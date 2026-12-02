import React, { useState, useEffect } from 'react';
import {
  Play,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Users,
  Flame,
  Sparkles,
} from 'lucide-react';
import type { Prize, DrawRecord, DrawSettings, StageScene } from '@/types';
import { StorageService } from '@/services/storage';
import { soundEngine } from '@/services/audio';
import { getPrizeTierConfig } from '@/constants/theme';

interface DrawControlModuleProps {
  onSyncStageScene?: (scene: StageScene, extra?: Record<string, unknown>) => void;
}

export const DrawControlModule: React.FC<DrawControlModuleProps> = ({ onSyncStageScene }) => {
  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [selectedPrizeId, setSelectedPrizeId] = useState<string>('');
  const [eligibleCount, setEligibleCount] = useState<number>(0);
  const [settings, setSettings] = useState<DrawSettings | null>(null);

  // Active Draw State
  const [activeDraw, setActiveDraw] = useState<DrawRecord | null>(null);
  const [drawState, setDrawState] = useState<'IDLE' | 'COUNTDOWN' | 'ROLLING' | 'REVEALED' | 'CONFIRMED'>('IDLE');
  const [countdownValue, setCountdownValue] = useState<number>(3);
  const [errorMessage, setErrorMessage] = useState('');

  // Invalidation Dialog
  const [isInvalidateOpen, setIsInvalidateOpen] = useState(false);
  const [invalidateReason, setInvalidateReason] = useState('Winner not present at podium');

  const loadData = async () => {
    try {
      const [prizeList, allSettings, history] = await Promise.all([
        StorageService.getPrizes(),
        StorageService.getSettings(),
        StorageService.getDrawHistory(),
      ]);
      setPrizes(prizeList);
      setSettings(allSettings);

      // Select first prize with remaining quantity
      const defaultPrize = prizeList.find((p) => p.remaining_quantity > 0) || prizeList[0];
      if (defaultPrize && !selectedPrizeId) {
        setSelectedPrizeId(defaultPrize.id);
      }

      // Check if there is an unconfirmed draw in progress (Crash recovery)
      const pending = history.find((d) => d.draw_status === 'pending_confirmation');
      if (pending) {
        setActiveDraw(pending);
        setDrawState('REVEALED');
      }

      // Query eligible candidate pool
      const participants = await StorageService.getParticipants(undefined, undefined, 'eligible');
      const confirmedIds = new Set(
        history.filter((d) => d.draw_status === 'confirmed').map((d) => d.participant_id)
      );

      const candidatePool = allSettings.allow_multiple_wins
        ? participants
        : participants.filter((p) => !confirmedIds.has(p.id));

      setEligibleCount(candidatePool.length);
    } catch (err) {
      console.error('Failed to load draw data:', err);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPrizeId]);

  const selectedPrize = prizes.find((p) => p.id === selectedPrizeId);

  // START THE GRAND DRAW
  const handleStartDraw = async () => {
    if (!selectedPrize) {
      setErrorMessage('Please select a prize category first');
      return;
    }
    if (selectedPrize.remaining_quantity <= 0) {
      setErrorMessage('This prize has no remaining units left to draw');
      return;
    }
    if (eligibleCount <= 0) {
      setErrorMessage('No eligible participants remain in the draw pool');
      return;
    }

    setErrorMessage('');
    soundEngine.playClick();

    try {
      // 1. Transactionally execute secure CSPRNG draw in SQLite BEFORE animation starts!
      // This guarantees fairness, immutability, and crash recovery!
      const draw = await StorageService.executeSecureDraw(selectedPrize.id);
      setActiveDraw(draw);

      // 2. Transition Stage to Countdown
      setDrawState('COUNTDOWN');
      const initialCountdown = settings?.countdown_seconds || 3;
      setCountdownValue(initialCountdown);

      if (onSyncStageScene) {
        onSyncStageScene('COUNTDOWN', {
          countdown: initialCountdown,
          prize: selectedPrize,
          poolSize: eligibleCount,
        });
      }

      // Run Countdown 3... 2... 1...
      let current = initialCountdown;
      soundEngine.playCountdown(current);

      const interval = setInterval(() => {
        current -= 1;
        setCountdownValue(current);

        if (current > 0) {
          soundEngine.playCountdown(current);
          if (onSyncStageScene) {
            onSyncStageScene('COUNTDOWN', {
              countdown: current,
              prize: selectedPrize,
              poolSize: eligibleCount,
            });
          }
        } else {
          clearInterval(interval);
          // 3. Transition to accelerated roll
          startNumberRoll(draw);
        }
      }, 1000);
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || 'Failed to initialize draw');
      setDrawState('IDLE');
    }
  };

  const startNumberRoll = (draw: DrawRecord) => {
    setDrawState('ROLLING');
    soundEngine.startTensionDrone();

    if (onSyncStageScene) {
      onSyncStageScene('DRAWING', {
        prize: selectedPrize,
        poolSize: eligibleCount,
      });
    }

    // Roll duration from settings
    const rollDuration = (settings?.animation_duration_seconds || 6) * 1000;

    setTimeout(() => {
      // 4. THE GRAND REVEAL
      soundEngine.stopTensionDrone();
      soundEngine.playRevealImpact();
      soundEngine.playCelebrationChime();

      setDrawState('REVEALED');

      if (onSyncStageScene) {
        onSyncStageScene('REVEAL', {
          winner: {
            drawId: draw.id,
            bibNumber: draw.bib_number_snapshot,
            participantName: draw.participant_name_snapshot,
            category: draw.category_snapshot,
            prizeName: draw.prize_name,
            prizeTier: draw.prize_tier,
          },
        });
      }
    }, rollDuration);
  };

  // CONFIRM WINNER
  const handleConfirmWinner = async () => {
    if (!activeDraw) return;
    soundEngine.playClick();
    soundEngine.playCelebrationChime();

    try {
      await StorageService.confirmWinner(activeDraw.id);
      setDrawState('CONFIRMED');

      if (onSyncStageScene) {
        onSyncStageScene('WINNER_CONFIRMATION', {
          drawId: activeDraw.id,
          bibNumber: activeDraw.bib_number_snapshot,
          name: activeDraw.participant_name_snapshot,
          prize: selectedPrize,
        });
      }

      await loadData();
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || 'Failed to confirm winner');
    }
  };

  // INVALIDATE WINNER WITH REASON & RE-DRAW
  const handleExecuteInvalidate = async () => {
    if (!activeDraw) return;
    soundEngine.playClick();

    try {
      await StorageService.invalidateWinner(activeDraw.id, invalidateReason);
      setIsInvalidateOpen(false);
      setActiveDraw(null);
      setDrawState('IDLE');

      if (onSyncStageScene) {
        onSyncStageScene('PRIZE_REVEAL', {
          prize: selectedPrize,
          poolSize: eligibleCount,
        });
      }

      await loadData();
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || 'Failed to invalidate winner');
    }
  };

  // Reset to next draw
  const handleNextDraw = () => {
    soundEngine.playClick();
    setActiveDraw(null);
    setDrawState('IDLE');
    if (onSyncStageScene) {
      onSyncStageScene('STANDBY');
    }
  };

  const tierConfig = getPrizeTierConfig(selectedPrize?.prize_tier);

  return (
    <div className="space-y-6">
      {/* Top Prize Selector Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Prize Selector */}
        <div className="p-4 rounded-2xl bg-[#0c101a] border border-[#1e2538] space-y-2">
          <label className="block text-xs font-mono uppercase tracking-wider text-neutral-400">
            Active Prize Target
          </label>
          <select
            value={selectedPrizeId}
            disabled={drawState === 'COUNTDOWN' || drawState === 'ROLLING'}
            onChange={(e) => {
              soundEngine.playClick();
              setSelectedPrizeId(e.target.value);
            }}
            className="w-full bg-[#131826] border border-[#263148] rounded-xl px-3.5 py-2.5 text-xs text-white font-semibold focus:outline-none focus:border-[#d4af37]"
          >
            {prizes.map((p) => (
              <option key={p.id} value={p.id}>
                [{p.prize_tier.toUpperCase()}] {p.name} ({p.remaining_quantity} of {p.quantity} left)
              </option>
            ))}
          </select>
        </div>

        {/* Selected Prize Card */}
        {selectedPrize && (
          <div
            className={`p-4 rounded-2xl bg-[#0c101a] border ${tierConfig.borderClass} flex items-center justify-between`}
          >
            <div>
              <span
                className={`text-[9px] font-mono tracking-widest uppercase px-2 py-0.5 rounded-full border ${tierConfig.badgeClass}`}
              >
                {tierConfig.label}
              </span>
              <h4 className="font-serif font-bold text-base text-white mt-1">
                {selectedPrize.name}
              </h4>
              <p className="text-[11px] text-neutral-400 line-clamp-1">{selectedPrize.description}</p>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-neutral-500 font-mono uppercase block">
                Units Left
              </span>
              <span className="text-xl font-mono font-black text-emerald-400">
                {selectedPrize.remaining_quantity}
              </span>
            </div>
          </div>
        )}

        {/* Candidate Pool Stat */}
        <div className="p-4 rounded-2xl bg-[#0c101a] border border-[#1e2538] flex items-center justify-between">
          <div>
            <span className="text-xs font-mono uppercase tracking-wider text-neutral-400 block">
              Candidate Pool Size
            </span>
            <span className="text-2xl font-serif font-bold text-[#ffd54f]">
              {eligibleCount.toLocaleString()} Runners
            </span>
            <div className="text-[11px] text-neutral-500 flex items-center gap-1 mt-0.5 font-mono">
              <CheckCircle className="w-3 h-3 text-emerald-400" />
              <span>
                {settings?.allow_multiple_wins ? 'Multiple wins enabled' : 'Duplicate winners excluded'}
              </span>
            </div>
          </div>
          <Users className="w-8 h-8 text-[#d4af37]/40" />
        </div>
      </div>

      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-700/50 text-xs text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Main Draw Action Arena */}
      <div className="p-8 rounded-3xl bg-gradient-to-b from-[#0e1322] to-[#070911] border border-[#222b40] shadow-2xl text-center relative overflow-hidden">
        {/* Background glow based on tier */}
        <div
          className="absolute -top-24 left-1/2 -translate-x-1/2 w-96 h-96 rounded-full blur-3xl pointer-events-none opacity-20"
          style={{ backgroundColor: tierConfig.accentColor }}
        />

        {/* STATE: IDLE */}
        {drawState === 'IDLE' && (
          <div className="space-y-6 max-w-md mx-auto relative z-10 py-6">
            <div className="w-20 h-20 mx-auto rounded-full bg-gradient-to-tr from-[#996515] via-[#ffd700] to-[#d4af37] p-[2px] shadow-[0_0_35px_rgba(212,175,55,0.3)]">
              <div className="w-full h-full rounded-full bg-[#090c14] flex items-center justify-center">
                <Flame className="w-10 h-10 text-[#fed22d]" />
              </div>
            </div>

            <div>
              <h3 className="text-2xl font-serif font-black text-white tracking-wide">
                Ready for Live Draw
              </h3>
              <p className="text-xs text-neutral-400 mt-1">
                Targeting <span className="text-[#ffd54f] font-semibold">{selectedPrize?.name}</span>{' '}
                from <span className="font-mono">{eligibleCount}</span> verified candidates.
              </p>
            </div>

            <button
              onClick={handleStartDraw}
              disabled={!selectedPrize || selectedPrize.remaining_quantity <= 0 || eligibleCount <= 0}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-[#ffd700] via-[#d4af37] to-[#aa820a] text-black font-black font-serif text-base tracking-wider shadow-[0_0_30px_rgba(212,175,55,0.4)] hover:brightness-110 active:scale-[0.98] transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              <Play className="w-5 h-5 fill-black" />
              <span>INITIATE LIVE DRAW</span>
            </button>
          </div>
        )}

        {/* STATE: COUNTDOWN */}
        {drawState === 'COUNTDOWN' && (
          <div className="space-y-4 py-8 relative z-10">
            <span className="text-xs font-mono uppercase tracking-[0.3em] text-[#ffd54f]">
              PREPARING LIVE SELECTION
            </span>
            <div className="text-8xl font-serif font-black text-gold-gradient animate-bounce">
              {countdownValue}
            </div>
            <p className="text-xs text-neutral-400 font-mono">Synchronizing Stage Video Wall...</p>
          </div>
        )}

        {/* STATE: ROLLING */}
        {drawState === 'ROLLING' && (
          <div className="space-y-6 py-8 relative z-10">
            <span className="text-xs font-mono uppercase tracking-[0.3em] text-emerald-400 font-semibold animate-pulse">
              ACCELERATING DIGITAL ARENA
            </span>
            <div className="text-7xl font-mono font-black text-white tracking-widest animate-pulse">
              8888
            </div>
            <p className="text-xs text-neutral-400 font-mono">
              OS CSPRNG Draw Securely Locked • Generating Tension...
            </p>
          </div>
        )}

        {/* STATE: REVEALED */}
        {(drawState === 'REVEALED' || drawState === 'CONFIRMED') && activeDraw && (
          <div className="space-y-6 max-w-xl mx-auto relative z-10 py-4">
            <div className="inline-flex items-center gap-2 px-4 py-1 rounded-full bg-emerald-950/60 border border-emerald-500/50 text-emerald-300 font-mono text-xs">
              <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                {drawState === 'CONFIRMED' ? 'WINNER CONFIRMED & COMMITTED' : 'WINNER SELECTED — AWAITING PODIUM VERIFICATION'}
              </span>
            </div>

            {/* Massive Winning Bib */}
            <div className="space-y-2">
              <div className="text-6xl sm:text-7xl font-mono font-black text-[#ffd54f] tracking-widest drop-shadow-[0_0_30px_rgba(254,210,45,0.5)]">
                #{activeDraw.bib_number_snapshot}
              </div>
              <div className="text-2xl sm:text-3xl font-serif font-bold text-white">
                {activeDraw.participant_name_snapshot}
              </div>
              <div className="text-xs font-mono text-neutral-400">
                Category: {activeDraw.category_snapshot} • Pool Size: {activeDraw.candidate_pool_size} Candidates
              </div>
            </div>

            {/* Operator Decision Actions */}
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-4 border-t border-[#222b40]">
              {drawState === 'REVEALED' && (
                <>
                  <button
                    onClick={handleConfirmWinner}
                    className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-700 text-white font-bold text-xs tracking-wider shadow-lg hover:brightness-110 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                  >
                    <CheckCircle className="w-4 h-4" />
                    <span>CONFIRM & RECORD WINNER</span>
                  </button>

                  <button
                    onClick={() => setIsInvalidateOpen(true)}
                    className="w-full sm:w-auto px-5 py-3 rounded-xl bg-red-950/60 border border-red-700/60 text-red-300 font-semibold text-xs hover:bg-red-900/60 transition-all flex items-center justify-center gap-2"
                  >
                    <XCircle className="w-4 h-4 text-red-400" />
                    <span>INVALIDATE & REDRAW</span>
                  </button>
                </>
              )}

              {drawState === 'CONFIRMED' && (
                <button
                  onClick={handleNextDraw}
                  className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#aa820a] text-black font-serif font-bold text-xs tracking-wider shadow-md hover:brightness-110 transition-all flex items-center gap-2"
                >
                  <Sparkles className="w-4 h-4 text-black" />
                  <span>PROCEED TO NEXT DRAW</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Invalidate Dialog Modal */}
      {isInvalidateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#0f131f] border border-[#2e374f] p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-2 text-red-400 font-serif font-bold text-base border-b border-[#222a3d] pb-3">
              <AlertTriangle className="w-5 h-5 text-red-400" />
              <span>Invalidate Winner & Record Reason</span>
            </div>

            <p className="text-xs text-neutral-300 leading-relaxed">
              Invalidating will preserve{' '}
              <span className="font-mono font-bold text-[#ffd54f]">
                Bib #{activeDraw?.bib_number_snapshot}
              </span>{' '}
              in the official audit ledger with the specified reason and allow an immediate redraw according to event rules.
            </p>

            <div className="space-y-3 text-xs">
              <label className="block text-neutral-400 font-mono">Select Reason for Invalidation:</label>
              <select
                value={invalidateReason}
                onChange={(e) => setInvalidateReason(e.target.value)}
                className="w-full bg-[#151a2a] border border-[#2b354d] rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-red-500"
              >
                <option value="Winner not present at podium within allotted time">
                  Winner not present at podium within allotted time
                </option>
                <option value="Bib number could not be physically verified">
                  Bib number could not be physically verified
                </option>
                <option value="Runner was disqualified from official marathon race">
                  Runner was disqualified from official marathon race
                </option>
                <option value="Participant voluntarily forfeited prize">
                  Participant voluntarily forfeited prize
                </option>
                <option value="Administrative error or race official instruction">
                  Administrative error or race official instruction
                </option>
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#222a3d]">
              <button
                type="button"
                onClick={() => setIsInvalidateOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#141926] text-neutral-300 hover:text-white text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteInvalidate}
                className="px-4 py-2 rounded-xl bg-red-600 text-white font-semibold text-xs hover:bg-red-500 transition-all"
              >
                Confirm Invalidation & Redraw
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
