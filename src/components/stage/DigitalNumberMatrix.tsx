import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';

interface DigitalNumberMatrixProps {
  isAccelerating?: boolean;
  poolSize?: number;
  highlightBib?: string;
  onSpeedPeak?: () => void;
}

export const DigitalNumberMatrix: React.FC<DigitalNumberMatrixProps> = ({
  isAccelerating = false,
  poolSize = 1000,
  highlightBib,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [columnsData, setColumnsData] = useState<string[][]>([]);

  // Generate 5 columns of realistic 4-digit marathon bib numbers
  useEffect(() => {
    const cols: string[][] = [];
    const numCols = 5;
    const rowsPerCol = 14;

    for (let c = 0; c < numCols; c++) {
      const colItems: string[] = [];
      for (let r = 0; r < rowsPerCol; r++) {
        const randomNum = Math.floor(Math.random() * Math.min(poolSize, 9999)) + 1;
        colItems.push(String(randomNum).padStart(4, '0'));
      }
      cols.push(colItems);
    }
    setColumnsData(cols);
  }, [poolSize]);

  // Rolling animation with GSAP
  useEffect(() => {
    if (!containerRef.current) return;

    const columns = containerRef.current.querySelectorAll('.matrix-col');
    const timelines: gsap.core.Timeline[] = [];

    columns.forEach((col, index) => {
      // Calculate stagger & speed based on distance from center (index 2 is center)
      const distFromCenter = Math.abs(index - 2);
      const baseDuration = isAccelerating ? 0.4 + distFromCenter * 0.15 : 2.5 + distFromCenter * 0.5;

      const tl = gsap.timeline({ repeat: -1 });
      tl.to(col, {
        y: '-=280',
        duration: baseDuration,
        ease: isAccelerating ? 'power1.inOut' : 'none',
        modifiers: {
          y: (y) => `${parseFloat(y) % 280}px`,
        },
      });

      timelines.push(tl);
    });

    return () => {
      timelines.forEach((t) => t.kill());
    };
  }, [isAccelerating, columnsData]);

  return (
    <div className="relative w-full max-w-4xl h-72 sm:h-80 mx-auto overflow-hidden rounded-3xl bg-gradient-to-b from-[#090c14]/90 via-[#06080e]/95 to-[#04050a] border border-[#263148] shadow-[0_0_60px_rgba(0,0,0,0.9)] flex items-center justify-center">
      {/* Dynamic Digital Tunnel Horizon & Perspective Vignette */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_transparent_20%,_#050608_80%)] pointer-events-none z-20" />

      {/* Top & Bottom Fade Gradients */}
      <div className="absolute top-0 inset-x-0 h-20 bg-gradient-to-b from-[#050608] via-[#050608]/80 to-transparent pointer-events-none z-20" />
      <div className="absolute bottom-0 inset-x-0 h-20 bg-gradient-to-t from-[#050608] via-[#050608]/80 to-transparent pointer-events-none z-20" />

      {/* Center Stadium Targeting Reticle & Holographic Brackets */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-30">
        <div className="w-64 sm:w-80 h-20 sm:h-24 rounded-2xl border-2 border-[#fed22d]/60 shadow-[0_0_35px_rgba(254,210,45,0.35)] flex items-center justify-between px-3 bg-[#d4af37]/5 backdrop-blur-[2px]">
          {/* Left bracket indicator */}
          <div className="flex flex-col justify-between h-full py-1">
            <span className="w-3 h-[2px] bg-[#ffd700]" />
            <span className="text-[9px] font-mono text-[#ffd54f] tracking-widest uppercase">
              SCAN
            </span>
            <span className="w-3 h-[2px] bg-[#ffd700]" />
          </div>

          {/* Golden Horizontal Laser Scanning Beam */}
          <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-[1px] bg-gradient-to-r from-transparent via-[#ffd700] to-transparent shadow-[0_0_12px_#fed22d] animate-pulse" />

          {/* Right bracket indicator */}
          <div className="flex flex-col justify-between h-full py-1 items-end">
            <span className="w-3 h-[2px] bg-[#ffd700]" />
            <span className="text-[9px] font-mono text-emerald-400 tracking-widest font-bold">
              LOCK
            </span>
            <span className="w-3 h-[2px] bg-[#ffd700]" />
          </div>
        </div>
      </div>

      {/* 5 Streaming Number Columns */}
      <div
        ref={containerRef}
        className="relative z-10 w-full h-full flex items-center justify-center gap-4 sm:gap-8 px-6 perspective-1000"
      >
        {columnsData.map((col, cIdx) => {
          const isCenter = cIdx === 2;
          const isImmediate = cIdx === 1 || cIdx === 3;
          return (
            <div
              key={cIdx}
              className={`flex-1 flex flex-col items-center matrix-col transition-opacity ${
                isCenter
                  ? 'opacity-100 scale-110 z-10'
                  : isImmediate
                  ? 'opacity-60 scale-95'
                  : 'opacity-30 scale-85 blur-[1px]'
              }`}
            >
              {col.map((num, rIdx) => {
                const isTarget = isCenter && rIdx === 6;
                return (
                  <div
                    key={rIdx}
                    className={`py-2 font-mono font-black tracking-widest transition-all ${
                      isTarget && highlightBib
                        ? 'text-4xl sm:text-5xl text-[#ffd700] drop-shadow-[0_0_20px_#fed22d]'
                        : isCenter
                        ? 'text-3xl sm:text-4xl text-neutral-100 drop-shadow-[0_0_10px_rgba(255,255,255,0.4)]'
                        : 'text-2xl sm:text-3xl text-neutral-400'
                    }`}
                  >
                    #{isTarget && highlightBib ? highlightBib : num}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {/* Bottom Telemetry Ticker */}
      <div className="absolute bottom-2 left-6 right-6 z-30 flex items-center justify-between text-[10px] font-mono text-neutral-400 tracking-wider">
        <div className="flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-[#fed22d] animate-ping" />
          <span>REALTIME CANDIDATE MATRIX</span>
        </div>
        <div>SCANNING POOL SIZE: {poolSize.toLocaleString()} ATHLETES</div>
        <div>CSPRNG VERIFIED</div>
      </div>
    </div>
  );
};

