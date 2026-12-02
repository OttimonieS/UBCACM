import React, { useEffect, useRef } from 'react';

interface RunningTrackBackgroundProps {
  glowIntensity?: number;
  showSpotlight?: boolean;
  isAccelerating?: boolean;
}

export const RunningTrackBackground: React.FC<RunningTrackBackgroundProps> = ({
  glowIntensity = 1,
  showSpotlight = true,
  isAccelerating = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };

    window.addEventListener('resize', handleResize);

    // Layer 1: Fine foreground gold dust particles
    const fgParticles = Array.from({ length: 55 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      radius: Math.random() * 1.5 + 0.6,
      speedX: (Math.random() - 0.5) * 0.4,
      speedY: -Math.random() * 0.5 - 0.15,
      alpha: Math.random() * 0.6 + 0.2,
    }));

    // Layer 2: Deep background out-of-focus golden bokeh orbs (adds cinematic depth)
    const bgBokeh = Array.from({ length: 16 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      radius: Math.random() * 14 + 8,
      speedX: (Math.random() - 0.5) * 0.15,
      speedY: -Math.random() * 0.2 - 0.05,
      alpha: Math.random() * 0.06 + 0.02,
    }));

    let time = 0;

    const render = () => {
      time += 0.016;
      ctx.clearRect(0, 0, width, height);

      // Deep Arena Atmosphere Gradient
      const bgGrad = ctx.createRadialGradient(
        width / 2,
        height * 0.2,
        40,
        width / 2,
        height * 0.55,
        Math.max(width, height) * 0.85
      );
      bgGrad.addColorStop(0, '#101420');
      bgGrad.addColorStop(0.35, '#080a10');
      bgGrad.addColorStop(0.75, '#040508');
      bgGrad.addColorStop(1, '#020304');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Deep Bokeh Orbs (Layer 2)
      ctx.save();
      bgBokeh.forEach((b) => {
        b.x += b.speedX;
        b.y += b.speedY;
        if (b.y < -20) {
          b.y = height + 20;
          b.x = Math.random() * width;
        }
        if (b.x < 0) b.x = width;
        if (b.x > width) b.x = 0;

        const bokehGrad = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.radius);
        bokehGrad.addColorStop(0, `rgba(254, 215, 79, ${b.alpha * glowIntensity})`);
        bokehGrad.addColorStop(1, 'rgba(212, 175, 55, 0)');
        ctx.fillStyle = bokehGrad;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();

      // Dual Volumetric Stadium Spotlights (Left and Right cross-beams sweeping)
      if (showSpotlight) {
        ctx.save();
        const sweepAngle1 = Math.sin(time * 0.7) * (width * 0.15);
        const sweepAngle2 = -Math.cos(time * 0.6) * (width * 0.15);

        // Spotlight 1: Upper Left Truss
        const spot1 = ctx.createLinearGradient(width * 0.15, -40, width * 0.5 + sweepAngle1, height * 0.85);
        const alpha1 = (0.07 + Math.sin(time * 2) * 0.015) * glowIntensity;
        spot1.addColorStop(0, `rgba(254, 210, 45, ${alpha1 * 1.8})`);
        spot1.addColorStop(0.4, `rgba(212, 175, 55, ${alpha1})`);
        spot1.addColorStop(1, 'rgba(0, 0, 0, 0)');

        ctx.fillStyle = spot1;
        ctx.beginPath();
        ctx.moveTo(width * 0.15 - 40, -40);
        ctx.lineTo(width * 0.15 + 40, -40);
        ctx.lineTo(width * 0.5 + sweepAngle1 + 180, height * 0.85);
        ctx.lineTo(width * 0.5 + sweepAngle1 - 180, height * 0.85);
        ctx.closePath();
        ctx.fill();

        // Spotlight 2: Upper Right Truss
        const spot2 = ctx.createLinearGradient(width * 0.85, -40, width * 0.5 + sweepAngle2, height * 0.85);
        const alpha2 = (0.07 + Math.cos(time * 2.2) * 0.015) * glowIntensity;
        spot2.addColorStop(0, `rgba(254, 210, 45, ${alpha2 * 1.8})`);
        spot2.addColorStop(0.4, `rgba(212, 175, 55, ${alpha2})`);
        spot2.addColorStop(1, 'rgba(0, 0, 0, 0)');

        ctx.fillStyle = spot2;
        ctx.beginPath();
        ctx.moveTo(width * 0.85 - 40, -40);
        ctx.lineTo(width * 0.85 + 40, -40);
        ctx.lineTo(width * 0.5 + sweepAngle2 + 180, height * 0.85);
        ctx.lineTo(width * 0.5 + sweepAngle2 - 180, height * 0.85);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Sophisticated Perspective Marathon Running Track
      ctx.save();
      const horizonY = height * 0.52;
      const bottomY = height + 40;
      const numLanes = 8;
      const laneWidthAtBottom = (width * 1.1) / numLanes;
      const laneWidthAtHorizon = (width * 0.38) / numLanes;
      const startXHorizon = width / 2 - (numLanes * laneWidthAtHorizon) / 2;
      const startXBottom = width / 2 - (numLanes * laneWidthAtBottom) / 2;

      // Track floor sheen / ambient ground reflection
      const groundGrad = ctx.createLinearGradient(0, horizonY, 0, bottomY);
      groundGrad.addColorStop(0, 'rgba(10, 14, 22, 0.4)');
      groundGrad.addColorStop(0.5, 'rgba(18, 24, 38, 0.6)');
      groundGrad.addColorStop(1, 'rgba(8, 10, 16, 0.95)');
      ctx.fillStyle = groundGrad;

      ctx.beginPath();
      ctx.moveTo(startXHorizon - 20, horizonY);
      ctx.lineTo(startXHorizon + numLanes * laneWidthAtHorizon + 20, horizonY);
      ctx.lineTo(startXBottom + numLanes * laneWidthAtBottom + 40, bottomY);
      ctx.lineTo(startXBottom - 40, bottomY);
      ctx.closePath();
      ctx.fill();

      // Running Lane Lines
      for (let i = 0; i <= numLanes; i++) {
        const xHorizon = startXHorizon + i * laneWidthAtHorizon;
        const xBottom = startXBottom + i * laneWidthAtBottom;

        ctx.beginPath();
        ctx.moveTo(xHorizon, horizonY);
        ctx.lineTo(xBottom, bottomY);

        const laneGrad = ctx.createLinearGradient(xHorizon, horizonY, xBottom, bottomY);
        const isBorder = i === 0 || i === numLanes;
        laneGrad.addColorStop(0, 'rgba(212, 175, 55, 0.05)');
        laneGrad.addColorStop(0.4, isBorder ? 'rgba(254, 210, 45, 0.25)' : 'rgba(212, 175, 55, 0.12)');
        laneGrad.addColorStop(1, isBorder ? 'rgba(254, 210, 45, 0.5)' : 'rgba(212, 175, 55, 0.3)');

        ctx.strokeStyle = laneGrad;
        ctx.lineWidth = isBorder ? 2.5 : 1.2;
        ctx.stroke();
      }

      // Moving distance hash marks (animated along perspective lines)
      const speedMultiplier = isAccelerating ? 80 : 35;
      const offset = (Date.now() / speedMultiplier) % 160;
      for (let yPos = horizonY + offset; yPos < bottomY; yPos += 160) {
        const progress = (yPos - horizonY) / (bottomY - horizonY);
        const wAtY = (width * 0.38) + progress * ((width * 1.1) - (width * 0.38));
        const leftX = width / 2 - wAtY / 2;

        ctx.beginPath();
        ctx.moveTo(leftX, yPos);
        ctx.lineTo(leftX + wAtY, yPos);
        ctx.strokeStyle = `rgba(212, 175, 55, ${progress * 0.18 * glowIntensity})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();

      // Foreground Crisp Gold Dust Embers (Layer 1)
      ctx.save();
      fgParticles.forEach((p) => {
        p.x += p.speedX;
        p.y += p.speedY * (isAccelerating ? 2.5 : 1);
        if (p.y < -10) {
          p.y = height + 10;
          p.x = Math.random() * width;
        }
        if (p.x < 0) p.x = width;
        if (p.x > width) p.x = 0;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(254, 215, 79, ${p.alpha * glowIntensity})`;
        ctx.shadowColor = '#d4af37';
        ctx.shadowBlur = 5;
        ctx.fill();
      });
      ctx.restore();

      animationFrameId = requestAnimationFrame(render);
    };

    render();

    return () => {
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(animationFrameId);
    };
  }, [glowIntensity, showSpotlight, isAccelerating]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 pointer-events-none z-0 w-full h-full"
    />
  );
};
