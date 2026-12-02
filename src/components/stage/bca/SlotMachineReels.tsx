import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

interface SlotMachineReelsProps {
  targetBib: string;
  isSpinning: boolean;
  isLocked: boolean;
  onAllLocked?: () => void;
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

interface SingleReelProps {
  targetDigit: string;
  reelIndex: number;
  totalReels: number;
  isSpinning: boolean;
  isLocked: boolean;
  onLocked?: () => void;
}

const SingleReel: React.FC<SingleReelProps> = ({
  targetDigit,
  reelIndex,
  isSpinning,
  isLocked,
  onLocked,
}) => {
  const [activeDigit, setActiveDigit] = useState<string>(targetDigit);
  const [reelLanded, setReelLanded] = useState<boolean>(isLocked);

  useEffect(() => {
    if (isLocked) {
      setActiveDigit(targetDigit);
      setReelLanded(true);
      return;
    }

    if (!isSpinning) {
      setActiveDigit(targetDigit);
      setReelLanded(false);
      return;
    }

    // Spin state: rapid cycling through 0-9
    setReelLanded(false);
    let timer: number;
    let spinInterval = 40; // 40ms swap speed

    const roll = () => {
      setActiveDigit(String(DIGITS[(Math.random() * DIGITS.length) | 0]));
      timer = window.setTimeout(roll, spinInterval);
    };

    timer = window.setTimeout(roll, spinInterval);

    // Staggered reel lock time: each reel locks 240ms after the previous one
    // e.g. Reel 0 locks at 1100ms, Reel 1 at 1340ms, Reel 2 at 1580ms...
    const lockDelay = 1100 + reelIndex * 260;

    const lockTimer = window.setTimeout(() => {
      window.clearTimeout(timer);
      setActiveDigit(targetDigit);
      setReelLanded(true);
      if (onLocked) onLocked();
    }, lockDelay);

    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(lockTimer);
    };
  }, [isSpinning, isLocked, targetDigit, reelIndex, onLocked]);

  return (
    <div className={`slot-drum-cylinder ${reelLanded ? 'is-landed' : isSpinning ? 'is-spinning' : ''}`}>
      {/* Top and Bottom Cylindrical Shadow Vane for 3D Curve Depth */}
      <div className="drum-curve-shadow top" />
      <div className="drum-curve-shadow bottom" />

      {/* Center Reel Window */}
      <div className="drum-viewport">
        <motion.div
          key={`${activeDigit}-${reelLanded ? 'landed' : 'spinning'}`}
          className={`drum-digit ${reelLanded ? 'locked-text' : 'spinning-text'} ${activeDigit === '1' ? 'is-one' : ''}`}
          initial={reelLanded ? { y: -30, filter: 'blur(8px)', opacity: 0.8 } : { y: 0 }}
          animate={reelLanded ? { y: 0, filter: 'blur(0px)', opacity: 1 } : { y: 0 }}
          transition={{ type: 'spring', stiffness: 500, damping: 25 }}
        >
          {activeDigit}
        </motion.div>
      </div>

      {/* Reel Locking Flash Rim */}
      {reelLanded && (
        <motion.div
          className="drum-lock-rim"
          initial={{ opacity: 1, scale: 1.08 }}
          animate={{ opacity: 0, scale: 1 }}
          transition={{ duration: 0.45 }}
        />
      )}
    </div>
  );
};

export const SlotMachineReels: React.FC<SlotMachineReelsProps> = ({
  targetBib,
  isSpinning,
  isLocked,
  onAllLocked,
}) => {
  // Ensure we have a valid bib string with at least 4 digits
  const bibStr = targetBib && targetBib.trim().length > 0 ? targetBib.trim() : '0000';
  const digits = bibStr.split('');
  const [lockedCount, setLockedCount] = useState<number>(0);

  useEffect(() => {
    if (isLocked) {
      setLockedCount(digits.length);
    } else if (isSpinning) {
      setLockedCount(0);
    }
  }, [isLocked, isSpinning, digits.length]);

  const handleReelLocked = () => {
    setLockedCount((prev) => {
      const next = prev + 1;
      if (next >= digits.length && onAllLocked) {
        onAllLocked();
      }
      return next;
    });
  };

  const allComplete = isLocked || lockedCount >= digits.length;

  return (
    <div
      className={`slot-machine-console ${allComplete ? 'all-locked' : isSpinning ? 'active-draw' : ''}`}
      data-testid="slot-machine-reels"
    >
      {/* Chrome Glass Bezel Top Strip */}
      <div className="slot-bezel-header">
        <span className="slot-bezel-title">BCA GRAND SELECTION DRUM</span>
        <div className="slot-bezel-indicators">
          {digits.map((_, i) => (
            <span
              key={i}
              className={`reel-dot ${i < lockedCount || allComplete ? 'locked' : isSpinning ? 'spinning' : ''}`}
            />
          ))}
        </div>
      </div>

      {/* Reel Cluster Array */}
      <div className="slot-reels-cluster">
        {digits.map((digit, idx) => (
          <SingleReel
            key={`reel-${idx}`}
            targetDigit={digit}
            reelIndex={idx}
            totalReels={digits.length}
            isSpinning={isSpinning}
            isLocked={isLocked}
            onLocked={handleReelLocked}
          />
        ))}
      </div>

      {/* Mechanical Reel Divider Lines & Glass Highlight Sweep */}
      <div className="slot-glass-reflection" />
    </div>
  );
};

export default SlotMachineReels;

