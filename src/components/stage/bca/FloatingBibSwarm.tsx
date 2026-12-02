import React, { useMemo } from 'react';
import { motion } from 'framer-motion';

export interface FloatingCardData {
  id: string;
  bib: string;
  category: string;
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  scale: number;
  delay: number;
}

interface FloatingBibSwarmProps {
  sampleBibs: string[];
  phase: 'idle' | 'swarm' | 'ingest' | 'hidden';
}

const CATEGORIES = ['42K FULL', '21K HALF', '10K RUN', 'ELITE CHAMP'];

export const FloatingBibSwarm: React.FC<FloatingBibSwarmProps> = ({ sampleBibs, phase }) => {
  // Generate 28 floating bib cards distributed in 3D perspective space
  const cards = useMemo<FloatingCardData[]>(() => {
    const list: FloatingCardData[] = [];
    const count = 28;

    for (let i = 0; i < count; i++) {
      // Pick bib from sampleBibs or generate formatted bib
      let bib = sampleBibs[i % Math.max(1, sampleBibs.length)];
      if (!bib) {
        bib = String((i * 137 + 1042) % 9999).padStart(4, '0');
      }

      // Distribute in an elliptical cloud around the arena, avoiding the center box
      const angle = (i / count) * Math.PI * 2 + (Math.sin(i) * 0.4);
      const radiusX = 380 + Math.sin(i * 2.3) * 220; // 160px to 600px outward
      const radiusY = 220 + Math.cos(i * 1.9) * 120; // 100px to 340px vertical
      const x = Math.cos(angle) * radiusX;
      const y = Math.sin(angle) * radiusY;
      const z = (Math.sin(i * 3.1) * 200) - 50; // -250px to +150px depth

      list.push({
        id: `swarm-card-${i}-${bib}`,
        bib,
        category: CATEGORIES[i % CATEGORIES.length],
        x,
        y,
        z,
        rotX: Math.sin(i * 1.5) * 24,
        rotY: Math.cos(i * 2.1) * 32,
        rotZ: (i % 2 === 0 ? 1 : -1) * (8 + (i * 3) % 18),
        scale: 0.75 + ((i % 5) * 0.08),
        delay: (i * 0.035),
      });
    }

    return list;
  }, [sampleBibs]);

  if (phase === 'hidden') return null;

  return (
    <div className="floating-swarm-container" aria-hidden="true">
      {cards.map((card, idx) => {
        // Animation states
        const isIngesting = phase === 'ingest';

        return (
          <motion.div
            key={card.id}
            className="swarm-bib-card"
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
            }}
            initial={{
              x: card.x,
              y: card.y,
              z: card.z,
              rotateX: card.rotX,
              rotateY: card.rotY,
              rotateZ: card.rotZ,
              scale: 0,
              opacity: 0,
            }}
            animate={
              isIngesting
                ? {
                    // Vortex attraction into center box (0, 0)
                    x: [card.x, card.x * 0.35, 0],
                    y: [card.y, card.y * 0.35, 0],
                    z: [card.z, -50, -180],
                    rotateX: [card.rotX, card.rotX * 2, 720],
                    rotateY: [card.rotY, card.rotY * 2, 720],
                    rotateZ: [card.rotZ, card.rotZ + 180, 540],
                    scale: [card.scale, card.scale * 0.5, 0.05],
                    opacity: [0.95, 0.8, 0],
                  }
                : {
                    // Swarm floating drift in 3D
                    x: [card.x, card.x + Math.sin(idx) * 18, card.x],
                    y: [card.y, card.y + Math.cos(idx) * 14, card.y],
                    z: card.z,
                    rotateX: card.rotX,
                    rotateY: card.rotY,
                    rotateZ: [card.rotZ - 3, card.rotZ + 3, card.rotZ - 3],
                    scale: card.scale,
                    opacity: 0.92,
                  }
            }
            transition={
              isIngesting
                ? {
                    duration: 0.95,
                    delay: idx * 0.038,
                    ease: [0.32, 0, 0.67, 0], // accelerating suction into center
                  }
                : {
                    scale: { duration: 0.5, delay: card.delay },
                    opacity: { duration: 0.5, delay: card.delay },
                    x: { duration: 3.5 + (idx % 3), repeat: Infinity, ease: 'easeInOut' },
                    y: { duration: 3.8 + (idx % 2), repeat: Infinity, ease: 'easeInOut' },
                    rotateZ: { duration: 4.2 + (idx % 3), repeat: Infinity, ease: 'easeInOut' },
                  }
            }
          >
            <div className="swarm-card-inner">
              <div className="swarm-card-header">
                <span className="swarm-card-event">BCA × CITRALAND</span>
                <span className="swarm-card-cat">{card.category}</span>
              </div>
              <div className="swarm-card-bib">{card.bib}</div>
              <div className="swarm-card-footer">
                <span className="swarm-card-dot" />
                <span className="swarm-card-label">RUNNER BIB</span>
              </div>
            </div>
          </motion.div>
        );
      })}
    </div>
  );
};

export default FloatingBibSwarm;

