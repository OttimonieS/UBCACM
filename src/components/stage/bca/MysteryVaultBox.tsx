import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Trophy } from 'lucide-react';

interface MysteryVaultBoxProps {
  isOpen: boolean;
  isRattling: boolean;
  isIngesting: boolean;
  isLocked: boolean;
  isGrand?: boolean;
  children: React.ReactNode;
}

export const MysteryVaultBox: React.FC<MysteryVaultBoxProps> = ({
  isOpen,
  isRattling,
  isIngesting,
  isLocked,
  isGrand = true,
  children,
}) => {
  return (
    <div
      className={`mystery-vault-box grand-prize-box ${isOpen ? 'is-open' : 'is-closed'} ${
        isRattling ? 'is-rattling' : ''
      } ${isIngesting ? 'is-ingesting' : ''} ${isLocked ? 'is-locked-revealed' : ''} ${
        isGrand ? 'tier-grand' : ''
      }`}
    >
      {/* Top Grand Prize Box Badge / Plaque */}
      <div className="grand-prize-box-crest">
        <Trophy size={14} className="crest-gold-icon" />
        <span>GRAND PRIZE BOX</span>
        <span className="crest-star">★</span>
      </div>

      {/* 3D Perspective Box Shadow & Horizon Pedestal */}
      <div className="vault-pedestal" />

      {/* Volumetric Interior Light Flash on Open */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            className="vault-open-flash"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1.25 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.6, ease: 'easeOut' }}
          />
        )}
      </AnimatePresence>

      {/* Ingestion Vortex Ring in Center when Sucking in Cards */}
      {isIngesting && (
        <div className="vault-vortex-portal">
          <div className="vortex-core-ring ring-1" />
          <div className="vortex-core-ring ring-2" />
          <div className="vortex-core-ring ring-3" />
          <div className="vortex-label">INGESTING CANDIDATE RUNNERS</div>
        </div>
      )}

      {/* Anticipation Seismic Energy Seams ("Box Want to Open") */}
      {isRattling && (
        <div className="vault-rattle-energy">
          <div className="energy-crack crack-left" />
          <div className="energy-crack crack-right" />
          <div className="energy-crack crack-top" />
          <div className="energy-crack crack-bottom" />
          <div className="vault-status-pill">
            <span className="blink-dot" /> GRAND BOX CHARGING · UNLOCKING
          </div>
        </div>
      )}

      {/* Main Grand Vault Housing Chamber */}
      <div className="vault-chamber">
        {/* Interior Slot Machine Compartment */}
        <div className="vault-interior">
          {children}
        </div>

        {/* Vault Mechanical Left Door / Panel */}
        <motion.div
          className="vault-door door-left"
          animate={
            isOpen
              ? { x: '-102%', opacity: 0.15, rotateY: -35 }
              : isRattling
              ? { x: ['0px', '-4px', '3px', '-2px', '0px'] }
              : { x: '0%', opacity: 1, rotateY: 0 }
          }
          transition={
            isOpen
              ? { duration: 0.75, ease: [0.16, 1, 0.3, 1] }
              : isRattling
              ? { repeat: Infinity, duration: 0.1 }
              : { duration: 0.4 }
          }
        >
          <div className="door-panel-texture">
            <div className="panel-gold-ribbon horizontal" />
            <div className="panel-bolt top" />
            <div className="panel-bolt bottom" />
            <div className="panel-seam-light" />
            <span className="door-chevron">«««</span>
          </div>
        </motion.div>

        {/* Vault Mechanical Right Door / Panel */}
        <motion.div
          className="vault-door door-right"
          animate={
            isOpen
              ? { x: '102%', opacity: 0.15, rotateY: 35 }
              : isRattling
              ? { x: ['0px', '4px', '-3px', '2px', '0px'] }
              : { x: '0%', opacity: 1, rotateY: 0 }
          }
          transition={
            isOpen
              ? { duration: 0.75, ease: [0.16, 1, 0.3, 1] }
              : isRattling
              ? { repeat: Infinity, duration: 0.1 }
              : { duration: 0.4 }
          }
        >
          <div className="door-panel-texture">
            <div className="panel-gold-ribbon horizontal" />
            <div className="panel-bolt top" />
            <div className="panel-bolt bottom" />
            <div className="panel-seam-light" />
            <span className="door-chevron">»»»</span>
          </div>
        </motion.div>

        {/* Center Grand Seal Badge on Closed Doors */}
        {!isOpen && (
          <div className="grand-box-center-seal">
            <Trophy size={20} className="seal-icon" />
          </div>
        )}
      </div>

      {/* Corner Brackets for Industrial Luxury Look */}
      <div className="vault-corner corner-tl" />
      <div className="vault-corner corner-tr" />
      <div className="vault-corner corner-bl" />
      <div className="vault-corner corner-br" />
    </div>
  );
};

export default MysteryVaultBox;
