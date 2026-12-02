import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { HelpCircle, Maximize, Minimize, Volume2, VolumeX } from 'lucide-react';
import type { Prize } from '@/types';

export interface StageHeaderProps {
  phase: string;
  tierIndex: number;
  drawIndex?: number;
  prizes?: Prize[];
  eventName?: string;
  eventYear?: string | number;
}

function Clock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <span data-testid="live-clock">
      {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} WIB
    </span>
  );
}

export const StageHeader: React.FC<StageHeaderProps> = ({
  phase,
  tierIndex,
  drawIndex = 0,
  prizes = [],
  eventYear = '2026',
}) => {
  const showProgress = !['idle', 'final'].includes(phase) && prizes.length > 0;

  return (
    <header className="stage-header">
      <div className="branding" data-testid="event-branding">
        <div className="brand-mark bca-mark">
          <span>BCA</span>
          <i />
        </div>
        <div className="brand-x">×</div>
        <div className="brand-mark citraland-mark">
          <span>CitraLand</span>
          <i />
        </div>
        <div className="brand-event">
          MARATHON <b>{eventYear}</b>
        </div>
      </div>

      {showProgress && (
        <div className="tier-progress" data-testid="tier-progress">
          {prizes.map((p, i) => {
            const isGrand = p.prize_tier === 'grand';
            const drawnForPrize = Math.max(0, p.quantity - p.remaining_quantity);
            const filled = Math.min(1, drawnForPrize / Math.max(1, p.quantity));
            const isCurrent = i === tierIndex;

            return (
              <div
                key={p.id}
                className={`tier-pip ${filled === 1 ? 'done' : ''} ${isCurrent ? 'current' : ''}`}
              >
                <i>
                  <b style={{ width: `${filled * 100}%` }} />
                </i>
                <span>
                  {isGrand ? 'GRAND' : `T${String(i + 1).padStart(2, '0')}`}
                  {isCurrent && p.quantity > 1
                    ? ` · ${Math.min(drawIndex + 1, p.quantity)}/${p.quantity}`
                    : ''}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div
        className="live-indicator hidden"
        data-testid="live-status"
        aria-hidden="true"
        style={{ display: 'none' }}
      >
        <Clock />
      </div>
    </header>
  );
};

export interface StageFooterProps {
  remaining: number;
  eventName?: string;
  eventYear?: string | number;
}

export const StageFooter: React.FC<StageFooterProps> = ({
  remaining: _remaining,
  eventName = 'BCA × CITRALAND MARATHON',
  eventYear = '2026',
}) => {
  return (
    <footer className="stage-footer hidden" aria-hidden="true" style={{ display: 'none' }}>
      <span data-testid="remaining-participants" className="hidden" aria-hidden="true" />
      <span data-testid="event-footer-label" className="hidden" aria-hidden="true">
        {eventName.toUpperCase()} {eventYear}
      </span>
    </footer>
  );
};

export interface StageControlsProps {
  muted?: boolean;
  onMute?: () => void;
  fullscreen?: boolean;
  onFullscreen?: () => void;
  onHelp?: () => void;
}

export const StageControls: React.FC<StageControlsProps> = ({
  muted = false,
  onMute,
  fullscreen = false,
  onFullscreen,
  onHelp,
}) => {
  return (
    <div className="stage-controls" data-testid="stage-controls">
      <button
        data-testid="fullscreen-button"
        aria-label="Toggle fullscreen"
        onClick={onFullscreen}
      >
        {fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
      </button>
      <button
        data-testid="sound-toggle-button"
        aria-label={muted ? 'Enable sound' : 'Mute sound'}
        onClick={onMute}
      >
        {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
      </button>
      <button
        data-testid="help-button"
        aria-label="Show controls"
        onClick={onHelp}
      >
        <HelpCircle size={18} />
      </button>
    </div>
  );
};

const KEYS = [
  ['SPACE / → / ENTER', 'Next step (clicker works too)'],
  ['1 – 9, 0', 'Redraw that winner slot (runner not present)'],
  ['F', 'Toggle fullscreen'],
  ['M', 'Mute / unmute audio control'],
  ['H', 'Show / hide this panel'],
  ['SHIFT + R', 'Reset presentation view'],
];

export interface HelpOverlayProps {
  open: boolean;
  onClose: () => void;
}

export const HelpOverlay: React.FC<HelpOverlayProps> = ({ open, onClose }) => {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="help-overlay"
          data-testid="help-overlay"
          onClick={onClose}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            className="help-card"
            initial={{ y: 24, scale: 0.97 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="eyebrow">OPERATOR CONTROLS</p>
            <h3>Keyboard shortcuts</h3>
            <ul>
              {KEYS.map(([k, v]) => (
                <li key={k}>
                  <kbd>{k}</kbd>
                  <span>{v}</span>
                </li>
              ))}
            </ul>
            <button data-testid="help-close-button" onClick={onClose}>
              CLOSE · ESC
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
