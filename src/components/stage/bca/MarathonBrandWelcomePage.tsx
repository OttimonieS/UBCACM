import React, { memo } from 'react';
import { getTaglineDisplayLines } from '@/constants/animationSettings';
import { PAGE_1_MARATHON_BRAND_WELCOME } from '@/types';
import { STAGE_BG_8K, STAGE_BG_FHD, useIsEmbeddedPreview } from './stageBrandAssets';

export interface MarathonBrandWelcomePageProps {
  /** Editable supporting description displayed beneath fixed TITLE.png */
  tagline?: string;
  /** Whether the supporting description is visible */
  showTagline?: boolean;
  /** Optional class name override */
  className?: string;
}

/**
 * PAGE_1_MARATHON_BRAND_WELCOME
 *
 * Audience-facing official BCA x CitraLand Marathon 2026 brand welcome page.
 * Faithfully reproduces the reference layout using the six original brand assets:
 * - Background_Image.png + Rectangle.png composited background
 * - Rectangle_Header.png top header bar
 * - BCA_Logo.png + vertical divider + Citraland_Logo.png
 * - Eyebrow + TITLE.png + configurable description
 */
export const MarathonBrandWelcomePage: React.FC<MarathonBrandWelcomePageProps> = memo(
  ({ tagline, showTagline = true, className = '' }) => {
    const taglineLines = getTaglineDisplayLines(tagline, showTagline);
    const isEmbedded = useIsEmbeddedPreview();

    return (
      <section
        className={`scene-brand-welcome ${className}`.trim()}
        data-testid="brand-welcome-page"
        data-page-id={PAGE_1_MARATHON_BRAND_WELCOME}
        aria-label="BCA x CitraLand Marathon 2026 Official Brand Welcome"
      >
        {/* Full-screen background (contains CitraLand top-left, BCA top-right, and sponsor footer) */}
        <div className="brand-welcome-bg" aria-hidden="true">
          <img
            src={isEmbedded ? STAGE_BG_FHD : STAGE_BG_8K}
            alt=""
            decoding={isEmbedded ? 'async' : undefined}
            className="brand-welcome-bg-image"
            draggable={false}
          />
        </div>

        {/* Centered vertical hero composition: TITLE.png placed cleanly over bg_new_polos_8k.jpg */}
        <div className="brand-welcome-content">
          <img
            src="/assets/brand-welcome/TITLE.png"
            alt="BCA CitraLand Marathon 2026 - Grit, Growth, Glory"
            className="brand-welcome-title-artwork"
            data-testid="brand-welcome-title-artwork"
            draggable={false}
          />

          {taglineLines && (
            <p className="brand-welcome-tagline" data-testid="brand-welcome-tagline">
              {taglineLines.map((line, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && <br />}
                  <span>{line}</span>
                </React.Fragment>
              ))}
            </p>
          )}
        </div>
      </section>
    );
  }
);

MarathonBrandWelcomePage.displayName = 'MarathonBrandWelcomePage';

export default MarathonBrandWelcomePage;
