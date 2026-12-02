import React, { useEffect, useMemo, useRef } from 'react';
import gsap from 'gsap';
import type {
  CanonicalStageScene,
  DrawAnimationSettings,
  StageAudioCueMeta,
  StageAudioCueName,
  WinningCandidate,
} from '@/types';
import {
  DEFAULT_ANIMATION_SETTINGS,
  sanitizeAnimationSettings,
} from '@/constants/animationSettings';
import {
  buildDigitRevealPlan,
  buildStaticThreeCardStack,
  computeMultiWinnerGridMetrics,
  partitionWinnersIntoRows,
  sampleDigitColumnState,
} from '@/utils/orbitReelMath';
import {
  type GrandBoxRefs,
  MultiCardWinnerRevealTimeline,
  resetWinnerCardRevealState,
  setWinnerRevealStateAttribute,
  WinnerChallengeBadgeRevealTimeline,
} from './timelines';

export interface VerticalThreeCardReelProps {
  boxRefsRef?: React.RefObject<GrandBoxRefs>;
  scene: CanonicalStageScene;
  winningBib: string;
  winnerName: string;
  winnerCategory: string;
  prizeName: string;
  winners?: WinningCandidate[];
  sampleBibs?: string[];
  poolBibs?: string[];
  batchIndex?: number;
  batchTotal?: number;
  isGrandPrize: boolean;
  animationSettings?: DrawAnimationSettings;
  previewRunNonce?: number;
  previewStartAtDigitPhase?: boolean;
  reelGroupRef?: React.RefObject<HTMLDivElement | null>;
  winnerTicketRef?: React.RefObject<HTMLDivElement | null>;
  neighborCardsRef?: React.RefObject<HTMLDivElement | null>;
  onAudioCue?: (cue: StageAudioCueName, meta?: StageAudioCueMeta) => void;
}

/**
 * Shared Winner Card presenter:
 * - Reused across both Single Draw (1 prominent center card) and Multiple Draw (up to 3 cards/row centered grid).
 * - Each card runs independent mechanical 6-digit odometer rolling and locks progressively.
 * - Challenge Category badge and winner identity remain hidden until all 6 digits on that card lock.
 */
export const STATIC_CARD_COUNT = 1;
const DIGIT_CELL_HEIGHT_PX = 104;

interface WinnerCardUnitProps {
  cardIndex: number;
  winningBib: string;
  winnerName: string;
  winnerCategory: string;
  prizeName: string;
  effectivePoolBibs: string[];
  cfg: DrawAnimationSettings;
  scene: CanonicalStageScene;
  isGrandPrize: boolean;
  isMultiCard: boolean;
  isPrimaryCard: boolean;
  isConfirmedCard: boolean;
  digitCellHeightPx: number;
  staggerDelaySec: number;
  previewRunNonce: number;
  boxRefsRef?: React.RefObject<GrandBoxRefs>;
  winnerTicketRef?: React.RefObject<HTMLDivElement | null>;
  onAudioCue?: (cue: StageAudioCueName, meta?: StageAudioCueMeta) => void;
}

const WinnerCardUnit: React.FC<WinnerCardUnitProps> = ({
  cardIndex,
  winningBib,
  winnerName,
  winnerCategory,
  prizeName,
  effectivePoolBibs,
  cfg,
  scene,
  isGrandPrize,
  isMultiCard,
  isPrimaryCard,
  isConfirmedCard,
  digitCellHeightPx,
  staggerDelaySec,
  previewRunNonce,
  boxRefsRef,
  winnerTicketRef,
  onAudioCue,
}) => {
  const staticStack = useMemo(
    () => buildStaticThreeCardStack(winningBib, winnerCategory, effectivePoolBibs, cfg),
    [winningBib, winnerCategory, effectivePoolBibs, cfg]
  );

  const digitPlan = useMemo(
    () => buildDigitRevealPlan(staticStack.neighbors.activeBib, cfg),
    [staticStack.neighbors.activeBib, cfg]
  );

  const cardShellRef = useRef<HTMLDivElement | null>(null);
  const cardRefsRef = useRef<GrandBoxRefs>({} as GrandBoxRefs);
  const digitDrumRefs = useRef<Array<HTMLDivElement | null>>([]);
  const digitStripRefs = useRef<Array<HTMLDivElement | null>>([]);
  const rafIdRef = useRef<number>(0);
  const hasTriggeredBadgeRevealRef = useRef<boolean>(false);
  const cardTlRef = useRef<gsap.core.Timeline | null>(null);
  const cardEntranceTweenRef = useRef<gsap.core.Tween | null>(null);
  const onAudioCueRef = useRef(onAudioCue);
  onAudioCueRef.current = onAudioCue;
  const lastSampledCharsRef = useRef<string[]>([]);
  const lockedColsRef = useRef<boolean[]>([]);

  const isSelectionPhase = scene === 'NUMBER_SELECTION';
  const isBoxRevealPhase = scene === 'BOX_REVEAL';
  const isHeroWinnerPhase = scene === 'WINNER_REVEAL' || scene === 'WINNER_CONFIRMED';
  const isConfirmed = scene === 'WINNER_CONFIRMED' || isConfirmedCard;

  const assignCardRef = <K extends keyof GrandBoxRefs>(key: K) => {
    return (el: GrandBoxRefs[K]) => {
      cardRefsRef.current[key] = el;
      if (!isMultiCard && isPrimaryCard && boxRefsRef?.current) {
        boxRefsRef.current[key] = el;
      }
    };
  };

  // Apply digit odometer strip transforms scaled cleanly to this card's responsive drum height
  const applyDigitOdometerState = useMemo(() => {
    return (digitElapsedSec: number) => {
      let emittedTickThisFrame = false;
      for (let c = 0; c < digitPlan.columns.length; c++) {
        const col = digitPlan.columns[c];
        const drumNode = digitDrumRefs.current[c];
        const stripNode = digitStripRefs.current[c];
        if (!drumNode || !stripNode) continue;

        const sample = sampleDigitColumnState(col, digitElapsedSec);
        const yOffset = -sample.stripPosition * digitCellHeightPx;
        stripNode.style.transform = `translate3d(0, ${yOffset.toFixed(2)}px, 0)`;

        if (isPrimaryCard && digitElapsedSec >= 0) {
          if (sample.isLocked) {
            if (!lockedColsRef.current[c]) {
              lockedColsRef.current[c] = true;
              onAudioCueRef.current?.('digit_lock', {
                columnIndex: c,
                totalColumns: digitPlan.columns.length,
                isGrand: isGrandPrize,
              });
            }
          } else if (sample.isActive) {
            const prevChar = lastSampledCharsRef.current[c];
            if (prevChar !== sample.currentChar) {
              lastSampledCharsRef.current[c] = sample.currentChar;
              if (!emittedTickThisFrame) {
                emittedTickThisFrame = true;
                onAudioCueRef.current?.('spin_tick', {
                  isFocusing: sample.isFocusing,
                  columnIndex: c,
                  isGrand: isGrandPrize,
                });
              }
            }
          }
        }

        if (sample.isLocked) {
          const pulse =
            sample.lockPulseProgress > 0 && sample.lockPulseProgress < 1
              ? 1 + Math.sin(sample.lockPulseProgress * Math.PI) * 0.085
              : 1;
          drumNode.style.transform = pulse !== 1 ? `scale(${pulse.toFixed(4)})` : '';
          drumNode.setAttribute('data-digit-locked', 'true');
          drumNode.setAttribute('data-digit-active', 'false');
          drumNode.setAttribute('data-digit-focusing', 'false');
          drumNode.setAttribute('data-digit-waiting', 'false');
          drumNode.setAttribute(
            'data-digit-pulse',
            sample.lockPulseProgress > 0 && sample.lockPulseProgress < 1 ? 'true' : 'false'
          );
        } else if (sample.isActive) {
          drumNode.style.transform = '';
          drumNode.setAttribute('data-digit-locked', 'false');
          drumNode.setAttribute('data-digit-active', 'true');
          drumNode.setAttribute('data-digit-focusing', sample.isFocusing ? 'true' : 'false');
          drumNode.setAttribute('data-digit-waiting', 'false');
          drumNode.setAttribute('data-digit-pulse', 'false');
        } else {
          drumNode.style.transform = '';
          drumNode.setAttribute('data-digit-locked', 'false');
          drumNode.setAttribute('data-digit-active', 'false');
          drumNode.setAttribute('data-digit-focusing', 'false');
          drumNode.setAttribute('data-digit-waiting', 'true');
          drumNode.setAttribute('data-digit-pulse', 'false');
        }
      }
    };
  }, [digitPlan, digitCellHeightPx, isPrimaryCard, isGrandPrize]);

  // 1. Drive mechanical digit rollers during NUMBER_SELECTION & staggered grid card entrance
  useEffect(() => {
    const maxLockTime = digitPlan.columns.reduce(
      (acc, col) => Math.max(acc, col.lockTimeSec),
      0
    );
    const activeTargetRefs = isMultiCard
      ? cardRefsRef.current
      : boxRefsRef?.current || cardRefsRef.current;

    if (isBoxRevealPhase) {
      hasTriggeredBadgeRevealRef.current = false;
      applyDigitOdometerState(-1);
      resetWinnerCardRevealState(activeTargetRefs);
      cardEntranceTweenRef.current?.kill();
      if (isMultiCard && cardShellRef.current) {
        gsap.set(cardShellRef.current, { opacity: 0, scale: 0.86, y: 18 });
      }
      return;
    }

    if (isHeroWinnerPhase) {
      applyDigitOdometerState(digitPlan.totalRevealSec + 1);
      cardEntranceTweenRef.current?.kill();
      if (isMultiCard && cardShellRef.current) {
        gsap.set(cardShellRef.current, { opacity: 1, scale: 1, y: 0 });
      }
      return;
    }

    if (!isSelectionPhase) {
      hasTriggeredBadgeRevealRef.current = false;
      applyDigitOdometerState(-1);
      resetWinnerCardRevealState(activeTargetRefs);
      cardEntranceTweenRef.current?.kill();
      if (isMultiCard && cardShellRef.current) {
        gsap.set(cardShellRef.current, { opacity: 0, scale: 0.86, y: 18 });
      }
      return;
    }

    // Multiple Draw cards enter together with subtle staggered fade/scale-up
    if (isMultiCard && cardShellRef.current) {
      cardEntranceTweenRef.current?.kill();
      cardEntranceTweenRef.current = gsap.fromTo(
        cardShellRef.current,
        { opacity: 0, scale: 0.86, y: 20 },
        {
          opacity: 1,
          scale: 1,
          y: 0,
          duration: 0.34,
          delay: staggerDelaySec,
          ease: 'back.out(1.25)',
          clearProps: 'transform',
        }
      );
    }

    // Start of NUMBER_SELECTION -> NUMBER_ROLLING (Challenge badge & winner info strictly hidden)
    hasTriggeredBadgeRevealRef.current = false;
    lastSampledCharsRef.current = [];
    lockedColsRef.current = [];
    resetWinnerCardRevealState(activeTargetRefs);
    setWinnerRevealStateAttribute(activeTargetRefs, 'NUMBER_ROLLING');

    if (isPrimaryCard) {
      if (isMultiCard) {
        onAudioCueRef.current?.('card_out_whoosh', {
          isMulti: true,
          isGrand: isGrandPrize,
        });
      }
      onAudioCueRef.current?.('spin_drum_roll_start', {
        durationSec: Math.max(1.2, maxLockTime),
        isGrand: isGrandPrize,
      });
    }

    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsedSec = (now - startTime) / 1000;
      applyDigitOdometerState(elapsedSec);

      // Once ALL six digits on this card have completely stopped rolling, transition
      // NUMBER_COMPLETED -> CHALLENGE_BADGE_REVEAL
      if (elapsedSec >= maxLockTime && !hasTriggeredBadgeRevealRef.current) {
        hasTriggeredBadgeRevealRef.current = true;
        if (isPrimaryCard) {
          onAudioCueRef.current?.('spin_drum_roll_stop', {
            withLockAccent: false,
            isGrand: isGrandPrize,
          });
        }
        WinnerChallengeBadgeRevealTimeline(activeTargetRefs, isGrandPrize, {
          unmanaged: isMultiCard,
        });
      }

      if (elapsedSec <= digitPlan.totalRevealSec + 0.35) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      }
    };

    rafIdRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (isPrimaryCard) {
        onAudioCueRef.current?.('spin_drum_roll_stop', {
          withLockAccent: false,
          isGrand: isGrandPrize,
        });
      }
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      cardEntranceTweenRef.current?.kill();
    };
  }, [
    isMultiCard,
    isSelectionPhase,
    isBoxRevealPhase,
    isHeroWinnerPhase,
    digitPlan,
    applyDigitOdometerState,
    staticStack.neighbors.activeBib,
    previewRunNonce,
    boxRefsRef,
    isGrandPrize,
    staggerDelaySec,
  ]);

  // 2. Drive per-card staged reveal & idle celebration timeline in Multiple Draw mode
  //    (Single Draw card animations remain orchestrated directly by GrandDrawMachine.)
  useEffect(() => {
    if (!isMultiCard) {
      cardTlRef.current?.kill();
      cardTlRef.current = null;
      return;
    }

    cardTlRef.current?.kill();
    cardTlRef.current = null;

    if (!isHeroWinnerPhase) {
      return;
    }

    if (cardShellRef.current) {
      gsap.set(cardShellRef.current, { opacity: 1, scale: 1, y: 0 });
    }

    cardTlRef.current = MultiCardWinnerRevealTimeline(cardRefsRef.current, {
      settings: cfg,
      isGrandPrize,
      staggerDelaySec: isConfirmed ? staggerDelaySec * 0.5 : staggerDelaySec,
      isConfirmed,
    });

    return () => {
      cardTlRef.current?.kill();
      cardTlRef.current = null;
    };
  }, [
    isMultiCard,
    isHeroWinnerPhase,
    isConfirmed,
    isGrandPrize,
    cfg,
    staggerDelaySec,
    winningBib,
    previewRunNonce,
  ]);

  const [, centerCard] = staticStack.cards;
  const resolvedCardPrizeName = prizeName?.trim() || 'Official Marathon Prize';
  const cardPrizeLengthClass =
    resolvedCardPrizeName.length > 52
      ? 'is-very-long-prize-text'
      : resolvedCardPrizeName.length > 32
        ? 'is-long-prize-text'
        : '';
  const slotPrefix = isPrimaryCard ? 'winner-slot-1' : `winner-slot-${cardIndex + 1}`;
  const cardShowOpacity = isMultiCard
    ? isSelectionPhase || isHeroWinnerPhase
      ? 1
      : 0
    : isBoxRevealPhase || isSelectionPhase || isHeroWinnerPhase
    ? 1
    : 0;

  const cardCore = (
    <>
      {/* A. Ambient Card Glow (BCA Blue + CitraLand Teal + Gold outer aura) */}
      <div
        ref={assignCardRef('winnerAmbientGlow')}
        className={`gdm-ticket-ambient-glow ${isGrandPrize ? 'is-grand-glow' : ''}`}
        data-testid="winner-card-ambient-glow"
        aria-hidden="true"
      />

      {/* Grand Prize Exclusive: Sparkling Stars Halo Around the Winner Card */}
      <div
        ref={assignCardRef('winnerSparkleStars')}
        className="gdm-winner-sparkle-stars"
        data-testid="grand-winner-sparkle-stars"
        style={{
          opacity: isHeroWinnerPhase && isGrandPrize ? 0.92 : 0,
          display: isGrandPrize ? 'block' : 'none',
        }}
        aria-hidden="true"
      >
        <span className="gdm-sparkle-star star-1">✦</span>
        <span className="gdm-sparkle-star star-2">✧</span>
        <span className="gdm-sparkle-star star-3">✦</span>
        <span className="gdm-sparkle-star star-4">✧</span>
        <span className="gdm-sparkle-star star-5">✦</span>
        <span className="gdm-sparkle-star star-6">✦</span>
      </div>

      <div
        ref={(el) => {
          cardRefsRef.current.winnerTicket = el;
          if (!isMultiCard && isPrimaryCard) {
            if (boxRefsRef?.current) {
              boxRefsRef.current.winnerTicket = el;
            }
            if (winnerTicketRef && 'current' in winnerTicketRef) {
              winnerTicketRef.current = el;
            }
          }
        }}
        className={`gdm-active-center-ticket ${
          isHeroWinnerPhase ? 'is-hero-expanded' : 'is-static-center-active'
        } ${isConfirmed ? 'is-confirmed' : ''} ${isMultiCard ? 'is-multi-grid-card' : ''}`}
        data-testid="winner-slot-1"
        data-winner-slot={slotPrefix}
        data-slot-role="active"
        data-card-index={cardIndex}
        data-winner-reveal-state={
          isHeroWinnerPhase
            ? 'WINNER_IDLE'
            : isSelectionPhase
            ? 'NUMBER_ROLLING'
            : 'INITIAL'
        }
        style={{
          opacity: cardShowOpacity,
          transform: 'translate3d(0, 0px, 0px) scale(1)',
        }}
      >
        {/* B. Animated Border Highlight Sweep along the Winner Card border */}
        <div className="gdm-ticket-border-sweep-clip" aria-hidden="true">
          <div
            ref={assignCardRef('winnerBorderSweep')}
            className="gdm-ticket-border-sweep"
            data-testid="winner-card-border-sweep"
          />
        </div>

        <div className="gdm-ticket-header-band">
          <span className="gdm-ticket-brand">BCA × CITRALAND MARATHON 2026</span>
          <div className="gdm-ticket-badges-group">
            {isGrandPrize && (
              <span
                ref={assignCardRef('winnerGrandBadge')}
                className="gdm-winner-grand-badge"
                data-testid="grand-prize-exclusive-badge"
                style={{
                  opacity: isHeroWinnerPhase ? 1 : 0,
                  transform: isHeroWinnerPhase
                    ? 'translate3d(0, 0px, 0) scale(1)'
                    : 'translate3d(0, -8px, 0) scale(0.76)',
                }}
              >
                ★ GRAND PRIZE
              </span>
            )}
            {/* 1. Challenge Category Badge: Hidden until all 6 digits on this card stop rolling */}
            <span
              ref={assignCardRef('winnerCategoryBadge')}
              className="gdm-ticket-category-pill"
              data-testid="winner-slot-1-category"
              data-badge-visible={isHeroWinnerPhase ? 'true' : 'false'}
              style={{
                opacity: isHeroWinnerPhase ? 1 : 0,
                transform: isHeroWinnerPhase
                  ? 'translate3d(0, 0px, 0) scale(1)'
                  : 'translate3d(0, -6px, 0) scale(0.78)',
              }}
            >
              {winnerCategory || centerCard.category}
            </span>
          </div>
        </div>

        <div className="gdm-ticket-body-core">
          {/* E. Ambient Floating Particles behind text and number boxes */}
          <div
            ref={assignCardRef('winnerCardParticles')}
            className="gdm-ticket-ambient-particles"
            data-testid="winner-card-ambient-particles"
            aria-hidden="true"
          >
            <span className="gdm-ticket-particle-mote p-gold p-1" />
            <span className="gdm-ticket-particle-mote p-blue p-2" />
            <span className="gdm-ticket-particle-mote p-white p-3" />
            <span className="gdm-ticket-particle-mote p-gold p-4" />
            <span className="gdm-ticket-particle-mote p-blue p-5" />
            <span className="gdm-ticket-particle-mote p-white p-6" />
            <span className="gdm-ticket-particle-mote p-gold p-7" />
            <span className="gdm-ticket-particle-mote p-blue p-8" />
          </div>

          <span className="gdm-reel-pin tl" />
          <span className="gdm-reel-pin tr" />
          <span className="gdm-reel-pin bl" />
          <span className="gdm-reel-pin br" />

          <div className="gdm-ticket-bib-caption">
            {isHeroWinnerPhase ? 'PEMENANG HARI INI' : 'PEMENANG HARI INI'}
          </div>

          {/* Progressive Left-to-Right Mechanical Digit Roller + D. Bib Number Highlight Sweep */}
          <div
            ref={assignCardRef('winnerOdometerRow')}
            className="gdm-digit-odometer-row"
            data-testid="active-card-digit-odometer"
            data-reveal-direction={cfg.revealDirection}
          >
            {digitPlan.columns.map((col, idx) => (
              <div
                key={col.columnIndex}
                ref={(el) => {
                  digitDrumRefs.current[idx] = el;
                }}
                className="gdm-digit-drum"
                data-testid={`digit-column-${idx}`}
                data-digit-locked={isHeroWinnerPhase ? 'true' : 'false'}
                data-digit-active={isHeroWinnerPhase ? 'false' : 'true'}
                data-digit-focusing="false"
                data-digit-waiting="false"
                data-digit-pulse="false"
              >
                <div
                  ref={(el) => {
                    digitStripRefs.current[idx] = el;
                  }}
                  className="gdm-digit-drum-strip"
                >
                  {col.stripChars.map((ch, sIdx) => (
                    <div
                      key={sIdx}
                      className={`gdm-digit-drum-cell ${ch === '·' ? 'is-placeholder-dot' : ''}`}
                    >
                      {ch}
                    </div>
                  ))}
                </div>
              </div>
            ))}

            {/* D. Left-to-Right Reflective Sweep across the 6 number boxes */}
            <div className="gdm-odometer-reflection-clip" aria-hidden="true">
              <div
                ref={assignCardRef('winnerBibSweep')}
                className="gdm-odometer-reflection-sweep"
                data-testid="winner-bib-reflection-sweep"
              />
            </div>
          </div>

          {/* Canonical string bib number for automated test verification & accessibility */}
          <span
            ref={assignCardRef('winnerBibText')}
            className="sr-only"
            data-testid="winner-slot-1-bib"
          >
            {staticStack.neighbors.activeBib}
          </span>

          {/* Winner Identity & Prize Metadata (Stages C & D after all digits lock) */}
          <div
            ref={assignCardRef('winnerMeta')}
            className={`gdm-winner-identity-panel ${
              isHeroWinnerPhase ? 'is-revealed' : 'is-concealed'
            }`}
          >
            <div ref={assignCardRef('winnerDividerEl')} className="gdm-ticket-divider" />
            {/* Stage C: Winner Name Reveal + Winner Name Emphasis Shimmer */}
            <div
              ref={assignCardRef('winnerNameEl')}
              className={`gdm-winner-runner-name${
                (winnerName ?? '').trim().length > 22 ? ' is-long-runner-name' : ''
              }`}
              data-testid="winner-slot-1-name"
            >
              <span className="gdm-winner-name-text">
                {isHeroWinnerPhase ? winnerName : ''}
              </span>
              <span
                ref={assignCardRef('winnerNameShimmer')}
                className="gdm-winner-name-shimmer"
                data-testid="winner-name-shimmer"
                aria-hidden="true"
              />
            </div>
            {/* Stage D: Prize Information Reveal (PRIZE WON label + prize name + Grand Prize accents) */}
            <div
              ref={assignCardRef('winnerPrizeRowEl')}
              className={`gdm-winner-prize-row ${
                isGrandPrize ? 'is-grand-prize-row' : ''
              } ${cardPrizeLengthClass}`.trim()}
            >
              <span
                ref={assignCardRef('winnerPrizeLabelEl')}
                className="gdm-winner-prize-label"
                data-testid="winner-slot-1-prize-label"
              >
                PRIZE WON
              </span>
              <div className="gdm-winner-prize-value-wrap">
                {isGrandPrize && (
                  <div
                    ref={assignCardRef('winnerPrizeAccents')}
                    className="gdm-winner-prize-accents"
                    data-testid="grand-prize-won-accents"
                    style={{ opacity: isHeroWinnerPhase ? 1 : 0 }}
                    aria-hidden="true"
                  >
                    <span className="grand-prize-accent-wing wing-left">✦</span>
                    <span className="grand-prize-accent-wing wing-right">✦</span>
                  </div>
                )}
                <span
                  ref={assignCardRef('winnerPrizeValueEl')}
                  className="gdm-winner-prize-value"
                  data-testid="winner-slot-1-prize-value"
                  title={resolvedCardPrizeName}
                >
                  {resolvedCardPrizeName}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="gdm-ticket-footer-band" />
      </div>
    </>
  );

  if (isMultiCard) {
    return (
      <div
        ref={cardShellRef}
        className="gdm-multi-winner-card-shell"
        data-testid={`multi-winner-card-shell-${cardIndex}`}
        data-card-index={cardIndex}
        style={{
          opacity: isSelectionPhase || isHeroWinnerPhase ? undefined : 0,
        }}
      >
        {cardCore}
      </div>
    );
  }

  return cardCore;
};

export const VerticalThreeCardReel: React.FC<VerticalThreeCardReelProps> = ({
  boxRefsRef,
  scene,
  winningBib,
  winnerName,
  winnerCategory,
  prizeName,
  winners,
  sampleBibs,
  poolBibs,
  batchIndex,
  batchTotal,
  isGrandPrize,
  animationSettings = DEFAULT_ANIMATION_SETTINGS,
  previewRunNonce = 0,
  reelGroupRef,
  winnerTicketRef,
  onAudioCue,
}) => {
  const cfg = useMemo(
    () => sanitizeAnimationSettings(animationSettings),
    [animationSettings]
  );

  const effectivePoolBibs = useMemo(
    () => sampleBibs ?? poolBibs ?? [],
    [sampleBibs, poolBibs]
  );

  const effectiveWinners = useMemo<WinningCandidate[]>(() => {
    if (winners && winners.length > 0) {
      return winners;
    }
    return [
      {
        drawId: 'primary-winner',
        bibNumber: winningBib,
        participantName: winnerName,
        category: winnerCategory,
        prizeName,
        prizeTier: isGrandPrize ? 'Grand Prize' : 'Main Prize',
      },
    ];
  }, [winners, winningBib, winnerName, winnerCategory, prizeName, isGrandPrize]);

  const isMultiDraw = effectiveWinners.length > 1;
  const rows = useMemo(
    () => partitionWinnersIntoRows(effectiveWinners, 3),
    [effectiveWinners]
  );
  const gridMetrics = useMemo(
    () => computeMultiWinnerGridMetrics(effectiveWinners.length),
    [effectiveWinners.length]
  );

  const rowsWithOffsets = useMemo(
    () =>
      rows.reduce<Array<{ row: WinningCandidate[]; startIndex: number }>>((acc, row) => {
        const prev = acc[acc.length - 1];
        const startIndex = prev ? prev.startIndex + prev.row.length : 0;
        acc.push({ row, startIndex });
        return acc;
      }, []),
    [rows]
  );

  const isSelectionPhase = scene === 'NUMBER_SELECTION';
  const isBoxRevealPhase = scene === 'BOX_REVEAL';
  const isHeroWinnerPhase = scene === 'WINNER_REVEAL' || scene === 'WINNER_CONFIRMED';
  const primaryWinner = effectiveWinners[0];
  const resolvedBatchPrizeName = prizeName?.trim() || 'Official Marathon Prize';

  return (
    <div
      ref={(el) => {
        if (boxRefsRef?.current) {
          boxRefsRef.current.reelStageContainer = el;
        }
        if (reelGroupRef && 'current' in reelGroupRef) {
          reelGroupRef.current = el;
        }
      }}
      className={`gdm-three-card-reel-stage ${isHeroWinnerPhase ? 'is-hero-winner' : ''} ${
        isGrandPrize ? 'is-grand-prize' : ''
      } ${isMultiDraw ? 'is-multi-winner-stage' : ''}`}
      data-testid="vertical-three-card-reel"
      data-visible-cards={effectiveWinners.length}
      data-single-winning-card={isMultiDraw ? 'false' : 'true'}
      data-multi-winner-grid={isMultiDraw ? 'true' : 'false'}
      data-size-tier={gridMetrics.sizeTier}
      style={{
        opacity: isBoxRevealPhase || isSelectionPhase || isHeroWinnerPhase ? 1 : 0,
        pointerEvents: isHeroWinnerPhase ? 'auto' : 'none',
      }}
    >
      {/* Top Celebration Banner during Scene 06 Final Reveal */}
      {isHeroWinnerPhase && (
        <div
          ref={(el) => {
            if (boxRefsRef?.current) {
              boxRefsRef.current.winnerHeaderLabel = el;
            }
          }}
          className={`gdm-hero-celebration-header ${
            isMultiDraw ? 'is-multi-winner-header' : ''
          }`}
          data-testid="winner-celebration-banner"
        >
          {(() => {
            const kickerText =
              scene === 'WINNER_CONFIRMED'
                ? isMultiDraw
                  ? `${effectiveWinners.length} PEMENANG RESMI TERKONFIRMASI`
                  : batchTotal && batchTotal > 1
                    ? `PEMENANG ${String(batchIndex || 1).padStart(2, '0')} DARI ${String(
                        batchTotal
                      ).padStart(2, '0')}`
                    : 'PEMENANG RESMI HADIR'
                : isMultiDraw
                  ? `${effectiveWinners.length} PEMENANG TERUNDI`
                  : batchTotal && batchTotal > 1
                    ? `PEMENANG ${String(batchIndex || 1).padStart(2, '0')} DARI ${String(
                        batchTotal
                      ).padStart(2, '0')}`
                    : null;
            return kickerText ? (
              <span className="gdm-hero-celebration-kicker">{kickerText}</span>
            ) : null;
          })()}
          <h2
            ref={(el) => {
              if (boxRefsRef?.current) {
                boxRefsRef.current.winnerCongratsLabel = el;
              }
            }}
            className="gdm-hero-celebration-title"
          >
            {scene === 'WINNER_CONFIRMED'
              ? isMultiDraw
                ? 'SELAMAT PARA PEMENANG!'
                : 'SELAMAT KEPADA PEMENANG!'
              : 'SELAMAT KEPADA'}
          </h2>
        </div>
      )}

      {!isMultiDraw ? (
        /* Single Draw: Prominent Center Winning Bib Card Viewport */
        <div
          className={`gdm-three-card-viewport ${isHeroWinnerPhase ? 'is-expanded-hero' : ''}`}
          data-single-winning-card="true"
        >
          <WinnerCardUnit
            cardIndex={0}
            winningBib={primaryWinner?.bibNumber || winningBib}
            winnerName={primaryWinner?.participantName || winnerName}
            winnerCategory={primaryWinner?.category || winnerCategory}
            prizeName={primaryWinner?.prizeName?.trim() || resolvedBatchPrizeName}
            effectivePoolBibs={effectivePoolBibs}
            cfg={cfg}
            scene={scene}
            isGrandPrize={isGrandPrize}
            isMultiCard={false}
            isPrimaryCard={true}
            isConfirmedCard={primaryWinner?.drawStatus === 'confirmed'}
            digitCellHeightPx={DIGIT_CELL_HEIGHT_PX}
            staggerDelaySec={0}
            previewRunNonce={previewRunNonce}
            boxRefsRef={boxRefsRef}
            winnerTicketRef={winnerTicketRef}
            onAudioCue={onAudioCue}
          />
        </div>
      ) : (
        /* Multiple Draw: Responsive Centered Grid Layout (Max 3/row, incomplete row at TOP) */
        <div
          className={`gdm-multi-winner-grid tier-${gridMetrics.sizeTier} ${
            isHeroWinnerPhase ? 'is-expanded-hero' : ''
          } ${isGrandPrize ? 'is-grand-grid' : ''}`}
          data-testid="multi-winner-cards-grid"
          data-winner-count={effectiveWinners.length}
          data-row-count={rows.length}
          data-size-tier={gridMetrics.sizeTier}
          style={
            {
              opacity: isSelectionPhase || isHeroWinnerPhase ? 1 : 0,
              '--mw-card-width': `${gridMetrics.cardWidthPx}px`,
              '--mw-drum-h': `${gridMetrics.digitCellHeightPx}px`,
              '--mw-drum-w': `${gridMetrics.digitDrumWidthPx}px`,
              '--mw-digit-font': `${gridMetrics.digitFontSizePx}px`,
              '--mw-digit-gap':
                gridMetrics.winnerCount <= 3
                  ? '9px'
                  : gridMetrics.winnerCount <= 6
                    ? '7px'
                    : '5px',
              '--mw-row-gap': `${gridMetrics.rowGapPx}px`,
              '--mw-col-gap': `${gridMetrics.colGapPx}px`,
            } as React.CSSProperties
          }
        >
          {rowsWithOffsets.map(({ row, startIndex }, rowIdx) => (
            <div
              key={`grid-row-${rowIdx}-${row.length}`}
              className="gdm-multi-winner-row"
              data-testid={`multi-winner-grid-row-${rowIdx}`}
              data-row-cards={row.length}
            >
              {row.map((w, colIdx) => {
                const cardIdx = startIndex + colIdx;
                const slotKey = `${w.drawId || w.bibNumber || 'winner'}-${cardIdx}`;
                return (
                  <WinnerCardUnit
                    key={slotKey}
                    cardIndex={cardIdx}
                    winningBib={w.bibNumber}
                    winnerName={w.participantName}
                    winnerCategory={w.category}
                    prizeName={w.prizeName?.trim() || resolvedBatchPrizeName}
                    effectivePoolBibs={effectivePoolBibs}
                    cfg={cfg}
                    scene={scene}
                    isGrandPrize={isGrandPrize}
                    isMultiCard={true}
                    isPrimaryCard={cardIdx === 0}
                    isConfirmedCard={w.drawStatus === 'confirmed'}
                    digitCellHeightPx={gridMetrics.digitCellHeightPx}
                    staggerDelaySec={Math.min(0.42, cardIdx * gridMetrics.staggerIntervalSec)}
                    previewRunNonce={previewRunNonce}
                    boxRefsRef={boxRefsRef}
                    onAudioCue={onAudioCue}
                  />
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
