import React, { memo, useEffect, useMemo, useState } from 'react';
import PrizeIcon from '@/components/stage/bca/PrizeIcon';
import { PrizeCutoutImage } from '@/components/stage/bca/PrizeCutoutImage';
import type { GrandBoxRefs } from '@/components/stage/grand-draw/timelines';
import type { Prize } from '@/types';
import { computePrizeImageStyle } from '@/utils/imageAdjustments';
import { getPrizeTierDisplayLabel } from '@/utils/prizePreview';
import { STAGE_BG_8K, STAGE_BG_FHD, useIsEmbeddedPreview } from './stageBrandAssets';

export interface PrizePreviewPageProps {
  prize: Prize;
  prizes?: Prize[];
  confirmedDrawsCount?: number;
  drawNumber?: number;
  className?: string;
  /** Shared GSAP ref map when mounted inside GrandDrawMachine for the unified flying showcase */
  boxRefs?: React.RefObject<GrandBoxRefs>;
  /** When true, omits duplicate stage background/header chrome already rendered by GrandDrawMachine */
  embeddedInStage?: boolean;
}

/**
 * Audience-facing Prize Presentation & Flying Showcase layer.
 * Supports both standalone stage rendering and unified GSAP 3D orbital flight
 * (Phase A Left Entrance -> Phase B 5s Center Hold & Zoom -> Phase C Glossy Sweep -> Phase D Right Exit)
 * inside GrandDrawMachine without unmounting the Prize Box.
 */
export const PrizePreviewPage: React.FC<PrizePreviewPageProps> = memo(
  ({
    prize,
    className = '',
    boxRefs,
    embeddedInStage = false,
  }) => {
    const [failedImagePath, setFailedImagePath] = useState<string | null>(null);
    const isEmbedded = useIsEmbeddedPreview();

    const assignRef = <K extends keyof GrandBoxRefs>(key: K) => {
      return (el: GrandBoxRefs[K]) => {
        if (boxRefs?.current) {
          boxRefs.current[key] = el;
        }
      };
    };

    const tierLabel = getPrizeTierDisplayLabel(prize.prize_tier);
    const trimmedImage = prize.image_path?.trim() || '';
    const hasValidImage =
      trimmedImage.length > 0 && failedImagePath !== trimmedImage;

    // Preload the prize image immediately to prevent any decoding gap during 60fps flight
    useEffect(() => {
      if (!trimmedImage) return;
      const img = new Image();
      img.decoding = 'async';
      img.src = trimmedImage;
    }, [trimmedImage]);

    const { containerStyle, imageStyle } = useMemo(
      () => computePrizeImageStyle(prize.image_settings),
      [prize.image_settings]
    );

    const descriptionText =
      prize.description?.trim() ||
      `${tierLabel} — BCA × CitraLand Marathon 2026`;

    return (
      <section
        ref={assignRef('prizeShowcaseWrapper')}
        className={`scene-prize-preview ${
          embeddedInStage ? 'is-embedded-in-stage' : ''
        } ${className}`.trim()}
        data-testid="prize-preview-page"
        data-prize-id={prize.id}
        data-prize-tier={prize.prize_tier}
        aria-label={`Prize Preview: ${prize.name}`}
      >
        {!embeddedInStage && (
          <>
            {/* Official Background (contains CitraLand top-left, BCA top-right, and sponsor footer) */}
            <div className="brand-welcome-bg ppv-bg-layer" aria-hidden="true">
              <img
                src={isEmbedded ? STAGE_BG_FHD : STAGE_BG_8K}
                alt=""
                decoding={isEmbedded ? 'async' : undefined}
                className="brand-welcome-bg-image"
                draggable={false}
              />
            </div>
          </>
        )}

        {/* Centered 3D Flying Presentation Body */}
        <div className="ppv-stage-body">
          {!embeddedInStage && (
            <div
              ref={assignRef('prizeShowcaseHeader')}
              className="ppv-header"
            >
              <h1 className="ppv-title" data-testid="prize-preview-header-name">
                {prize.name}
              </h1>
            </div>
          )}

          {/* 3D Orbital Flight Stage & Center Product Showcase */}
          <div className="ppv-flight-stage">
            <div
              ref={assignRef('prizeShowcaseFloat')}
              className="ppv-float-anchor"
            >
              <article
                ref={assignRef('prizeShowcaseCard')}
                className={`ppv-card ${
                  prize.prize_tier === 'grand' ? 'is-grand' : ''
                }`.trim()}
                data-testid="prize-preview-card"
              >
                <div className="ppv-card-inner">
                  <div
                    className="ppv-image-frame"
                    style={hasValidImage ? containerStyle : undefined}
                    data-testid="prize-preview-image-frame"
                  >
                    {hasValidImage ? (
                      <PrizeCutoutImage
                        src={trimmedImage}
                        alt={prize.name}
                        style={imageStyle}
                        className="ppv-prize-image"
                        data-testid="prize-preview-image"
                        draggable={false}
                        onError={() => setFailedImagePath(trimmedImage)}
                      />
                    ) : (
                      <div
                        className="ppv-placeholder"
                        data-testid="prize-preview-placeholder"
                      >
                        <PrizeIcon
                          name={prize.animation_style || prize.name}
                          size={96}
                          strokeWidth={1.35}
                          className="ppv-placeholder-icon"
                        />
                        <span className="ppv-placeholder-tier">{tierLabel}</span>
                      </div>
                    )}
                  </div>

                  <div className="ppv-card-copy">
                    <h2
                      className="ppv-card-name"
                      data-testid="prize-preview-card-name"
                    >
                      {prize.name}
                    </h2>
                    <p
                      className="ppv-card-desc"
                      data-testid="prize-preview-card-desc"
                    >
                      {descriptionText}
                    </p>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </div>
      </section>
    );
  }
);

PrizePreviewPage.displayName = 'PrizePreviewPage';

export default PrizePreviewPage;
