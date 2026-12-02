# BCA × CitraLand Marathon — Architectural Specification (The Grand Draw: Orbit to Reveal)

## 1. Executive Summary
**BCA × CitraLand Marathon — Grand Bib Draw** is a broadcast-grade desktop lucky draw production system engineered for 4K LED video walls and projectors. Built around **THE GRAND DRAW: ORBIT TO REVEAL**, the clean, side-panel-free audience projector connects six continuous scenes into a single cohesive mechanism:
1. **Scene 01 — The Orbit:** Marathon race bibs circulate around the central 3D BCA Blue & Gold Gift Box in a 3D-projected elliptical stadium orbit, passing both behind and in front of the box.
2. **Scene 02 — The Convergence:** Orbital velocity accelerates as the orbital radius contracts smoothly and bib cards spiral inward into the throat of the Gift Box.
3. **Scene 03 — Vertical Gift Box Opening:** The Gift Box trembles progressively with golden seam light and sparks, pauses briefly in anticipation, and lifts its lid **vertically upward** (`x = 0`) while staying centered on stage.
4. **Scene 04 — Vertical Three-Card Slot Reveal:** Emerging vertically from the open Gift Box is a strictly **3-card** marathon bib carousel (`PREVIOUS` top, `ACTIVE` center, `NEXT` bottom).
5. **Scene 05 — Progressive Individual Digit Reveal:** Inside the `ACTIVE` center card, mechanical odometer digit drums roll vertically and lock sequentially one-by-one (`left-to-right` or `right-to-left`) onto the CSPRNG-persisted `winningBib` with all leading zeros preserved (`000969`).
6. **Scene 06 — Final Winner Reveal:** Flanking `PREVIOUS` and `NEXT` cards fade out, the golden spotlight intensifies, and the center card expands into the Hero Winner Presentation (`THE WINNER IS`, `000969`, Runner Name, Category, Prize Name, and `CONGRATULATIONS!`).

---

## 2. Technology Stack

### Frontend & Operator Console
- **Framework:** React 19 + TypeScript (`strict`, `verbatimModuleSyntax`, `noUnusedLocals`)
- **Build Pipeline:** Vite 8 + Tailwind CSS v4 (`@tailwindcss/vite`) with vendor chunk splitting (`ui-vendor`, `motion-vendor`, `spreadsheet-vendor`)
- **Typography & Palette:** *Barlow Condensed* (stage display & bib numbers), *DM Mono* (telemetry & counters), *Manrope* (UI & copy); BCA Blue (`#0068B5`), CitraLand Green (`#10A97D`), Teal (`#25C6C0`), Midnight Navy (`#07111F`), and Metallic Gold (`#F5B942`).

### Desktop & Multi-Window Synchronization
- **Host Runtime:** Tauri 2 (Rust 1.98+ + Windows WebView2)
- **Database & CSPRNG:** Bundled SQLite 3 (`rusqlite`) + OS CSPRNG (`rand::rngs::OsRng` in Tauri, `crypto.getRandomValues` in web simulation mode). Fresh databases automatically seed **1,000 dummy marathon participants** (`000001`–`001000`) once via `INITIAL_SEED_1000` audit tracking.
- **Sync Bus (`src/services/stageSync.ts`):** Synchronizes Operator Console and `/stage` Projector Display in real time via Tauri `emit`/`listen`, `BroadcastChannel`, `storage` events, live `DrawAnimationSettings` broadcasts, and 2.5s projector heartbeats.

### Orbit-to-Reveal Kinematics & 4K Stage Graphics
- **Dual-Depth 4K Orbit & Particle Canvas (`src/components/stage/grand-draw/BibAndParticleCanvas.tsx`):**
  - Renders synchronized back-pass (`.grand-draw-orbit-back-canvas`, `z-index: 11`) and front-pass (`.grand-draw-fx-canvas`, `z-index: 38`) 2D canvases sandwiching `.gdm-center-stage` (`z-index: 20`), enabling pre-rendered `2x` marathon bib sprites (`createBibSprite`) to pass genuinely behind and in front of the 3D Gift Box at 60 FPS with zero DOM churn.
- **Pure Analytical Kinematics (`src/utils/orbitReelMath.ts`):**
  - `createOrbitCardPool`, `computeOrbitPhaseKinematics`, and `sampleOrbitCardTransform`: 3-lane elliptical stadium orbit, smooth angular acceleration, spiral convergence into the box throat, and deterministic front/back depth sorting.
  - `computeAdjacentBibNeighbors`, `buildVerticalReelPlan`, and `sampleVerticalReel`: $C^1/C^2$-continuous vertical mechanical slot trajectory landing cleanly on `landingSlotIndex` with `entries[K-1] = previousBib`, `entries[K] = winningBib`, and `entries[K+1] = nextBib`.
  - `buildDigitRevealPlan` and `sampleDigitColumnState`: staggered mechanical `0–9` odometer columns locking sequentially at `digitRevealInterval` (`350ms` default) with zero `Math.random()`.
- **Unified Vertical 3-Card Reel & Hero Card (`src/components/stage/grand-draw/VerticalThreeCardReel.tsx`):** Recycles a fixed 4-node DOM ring pool via GPU `translate3d(0, y, 0)` transforms (`visibleCards: 3` enforced unconditionally) and transitions seamlessly from active center slot to odometer digit lock to expanded Scene 06 Hero Winner Card without DOM swaps.
- **Configurable GSAP Timelines (`src/components/stage/grand-draw/timelines.ts`):** Driven by `DrawAnimationSettings` (`src/constants/animationSettings.ts`) with per-draw **`animationSettingsSnapshot`** isolation.

---

## 3. Route & Page Architecture

| Route | Component | Purpose |
|---|---|---|
| `/operator/participants` | `src/pages/operator/ParticipantsPage.tsx` | Manual runner entry/edit/delete (preserving leading-zero string bibs e.g. `000123`), 1-click **`+ 1,000 Dummy Runners`** generator, CSV/XLSX import with field mapping, duplicate & invalid row reporting, search, filtering, and pagination. |
| `/operator/prizes` | `src/pages/operator/PrizeSelectionPage.tsx` | Visual prize card grid, prize CRUD & image upload, two-step card selection → detail inspection → **`PREPARE DRAW`** validation (`remaining_quantity > 0` and `eligiblePool > 0`). |
| `/operator/draw` | `src/pages/operator/LiveDrawControlPage.tsx` | Live projector telemetry, state-guarded controls (`LAUNCH STAGE`, `START DRAW`, `REVEAL WINNER`, `CONFIRM WINNER`, `INVALIDATE & REDRAW`, `NEXT DRAW`, `RESET PRESENTATION`), snapshot timing orchestration, and crash recovery. |
| `/operator/winners` | `src/pages/operator/WinnersAndSettingsPage.tsx` | Official confirmed/invalidated draw audit ledger, XLSX export, and general event/exclusion rules. |
| `/operator/settings` | `src/pages/operator/AnimationSettingsPage.tsx` | Dedicated **Presentation Settings → Orbit & Reveal Animation** console (Orbit, Box, Vertical 3-Card Reel, Digit Reveal, Final Reveal & 4K Quality controls, SQLite `animation_config_json` persistence, and embedded non-destructive **Live Preview Stage**). |
| `/stage` (`/?route=/stage`) | `src/components/stage/StageDisplayShell.tsx` | Simplified audience-facing 16:9 4K projector presentation (`BcaStageDisplay` + `GrandDrawMachine`). |

---

## 4. Presentation State Machine & Snapshot Isolation

```
WELCOME ──(Prepare Draw)──► DRAW_PREPARATION / READY (Enlarged Closed 3D Gift Box Centered)
                                    │
                  (Start Draw: CSPRNG Persists 1 Winner + Freezes animationSettingsSnapshot)
                                    ▼
                                COUNTDOWN (3 → 2 → 1 Above Closed Box)
                                    │
                                    ▼
                              BOX_ANIMATION (Scene 01 Elliptical Bib Orbit → Scene 02 Box Convergence → Scene 03 Progressive Box Shake)
                                    │
                                    ▼
                               BOX_REVEAL (Scene 03 Vertical Lid Lift + Golden Light Bloom + 3-Card Slot Viewport Emerges)
                                    │
                                    ▼
                            NUMBER_SELECTION (Scene 04 Vertical 3-Card Slot Spin → Scene 05 Progressive Odometer Digit Lock)
                                    │
                                    ▼
                              WINNER_REVEAL (Scene 06 Flanking Cards Fade + Hero Winner Card Expands Under Golden Spotlight)
                                 /     \
                  (Confirm Winner)     (Invalidate & Redraw)
                        ▼                       ▼
                WINNER_CONFIRMED             READY (Closed Box)
                        │
                   (Next Draw)
                        ▼
             NEXT_DRAW ──► READY (Closed Box for Draw X+1 of Y)
```

---

## 5. Performance & 4K Optimizations
- **Zero Per-Frame React State or DOM Allocation:** Elliptical orbit projection, seam sparks, and celebration particles run on dual pre-rendered offscreen sprite canvases; the 3-card vertical reel and odometer strips mutate `transform` / `opacity` imperatively via `requestAnimationFrame` on fixed DOM nodes.
- **Configurable Quality Tiers (`renderingQuality`):** `Performance` (`1.0x`), `Balanced` (`1.5x`), and `High` (`2.0x` native `3840×2160` 4K backing store) with automatic FPS step-down guard if frame delta exceeds `22ms`.
- **SQLite + LocalStorage Persistence:** `draw_settings.animation_config_json` stores serialized `DrawAnimationSettings` across browser refreshes, Tauri restarts, and projector reconnections.
