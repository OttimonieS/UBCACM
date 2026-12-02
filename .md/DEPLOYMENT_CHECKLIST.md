# BCA × CitraLand Marathon — Production Deployment & Verification Guide

## 1. Target Hardware, Pure Fullscreen Architecture & 4K Display Support
- **OS:** Windows 10 / 11 (x64) with Microsoft WebView2 Runtime
- **Primary Projector Target:** **3840 × 2160 (4K UHD @ 60Hz)** (set **Rendering Quality → High (4K)** in `/operator/settings` on dedicated GPUs, or **Balanced** on integrated GPUs)
- **Additional Verified Stage Resolutions:** `2560 × 1440`, `1920 × 1080`, `1600 × 900`, `1366 × 768`
- **Native Tauri Borderless Fullscreen Architecture:**
  - Rust backend commands (`projector_list_monitors`, `projector_launch_window`, `projector_close_window`, `projector_get_status` in `src-tauri/src/lib.rs`) enumerate connected monitors and spawn/manage the `"stage"` webview window directly on the operator-selected display with `.decorations(false)` and `.fullscreen(true)`.
  - Zero audience-facing UI controls exist in `/stage` (`<StageControls />`, `<HelpOverlay />`, `← Operator Console`, and browser fullscreen overlays have been completely removed from the stage DOM).
- **Typography & Offline 4K Vector Pipeline:**
  - **Main Display Headline:** `Barlow Condensed` ExtraBold (`800`) with dynamic `computeHeadlineTypography` scaling (`68px–220px`).
  - **Supporting Editorial Tagline:** `Manrope` Medium (`500`, `26px/1.52`, `-0.012em` letter-spacing, `#d6e4f0` color) for clean sentence-case readability at long viewing distances.
  - **Technical Metadata & Bib Numerals:** `IBM Plex Mono` / `JetBrains Mono` / `DM Mono` with offline system font fallbacks.
  - **100% Offline-Capable:** Bundled SQLite database and pure CSS/SVG 4K stadium lighting backdrop (`.bd-photo` uses resolution-independent CSS radial/linear gradients with zero external Unsplash URL dependencies).
- **Audio Note:** Audio / SFX are intentionally muted and omitted in this release; venue audio is operated independently from the mixing desk.

---

## 2. Verification, Build & Packaging Commands

```powershell
# 1. TypeScript strict compiler verification
npx tsc -b

# 2. Static lint analysis
npx oxlint

# 3. Full automated regression suite (DB/CSPRNG, Stage Contracts, Workflow, Orbit-to-Reveal, 3D Prize Carousel & Pure Fullscreen Projector)
npm test

# 4. Production Vite frontend bundle
npm run build

# 5. Rust / Tauri backend unit tests & Windows installer build
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri:build
```

---

## 3. SQLite Database, Single Source of Truth Prize Sync & Recovery Protocol
- **Windows SQLite Path:** `%APPDATA%\com.grandbibdraw.app\grand_bib_draw.sqlite`
- **Root Cause & Single Source of Truth Prize Architecture:**
  - *Previous Issue Resolved:* Previously, `PrizeSelectionPage` did not emit cross-window prize mutation events, `BcaStageDisplay` only fetched prizes on scene transitions (ignoring empty arrays when the last prize was deleted), `WebSimulationStore` cached stale in-memory arrays across windows, and hard-deleting a prize with historical draws cascaded into `draws`.
  - *Unified Architecture:* The SQLite `prizes` table (`id`, `name`, `description`, `prize_tier`, `quantity`, `remaining_quantity`, `image_path`, `display_order`, `animation_style`, `status`, `created_at`, `updated_at`) accessed via `StorageService` is the single source of truth for CRM Prize Selection, Live Draw Control, and the `/stage` 3D Prize Orbit.
  - *Cross-Window Event Synchronization (`prizes:updated` & `prizes:ack`):* Every CRM prize create, edit, delete, archive, or reorder persists to storage first and then broadcasts `prizes:updated` over `BroadcastChannel('grand_bib_draw_stage_sync_v1')`, Tauri event `prizes:updated`, and `localStorage`. The `/stage` projector immediately reconciles its active showcase prizes (`status !== 'archived'`) without restarting the orbit timeline and replies with `prizes:ack` so the CRM header badge transitions from `SYNCHRONIZING...` to `PROJECTOR SYNCED`.
  - *Dynamic 3D Orbit Card Distribution (`1..20+` Active Prizes):* `preparePrizeOrbitItems` and `resolvePrizeOrbitGeometry` in `src/utils/prizeOrbitMath.ts` dynamically distribute any number of active showcase prizes (`angleStep = 2 * Math.PI / N`) around the stationary central axis while adapting 3:4 portrait card dimensions (`345×460` for `1–4` cards, smooth scaling for `5–8` and `9–20+` cards), orbital radius `rx`, Z-depth `depth`, and rear-card scale attenuation while maintaining the exact 2.0-second front-center spotlight pause.
  - *Historical Winner & Active Draw Protection:* Deleting a prize with historical draw records automatically sets `status = 'archived'` (`UPDATE prizes SET status = 'archived'`) so `draws JOIN prizes` winner history is never lost. Deleting or archiving a prize with an active/pending draw is blocked at both the UI and database layers, and `BcaStageDisplay` freezes `frozenActiveDrawPrizeRef` while a draw animation is rolling.
- **Persisted Configuration:** All CRM **Stage Content & Branding** (`titleLine1`, `titleLine2`, `tagline`, `showTagline`) and **Orbit & Reveal / 3D Prize Carousel** parameters are stored in `draw_settings.animation_config_json` in SQLite (mirrored to `localStorage` key `gbd_animation_settings_v1`, with `visibleCards: 3` strictly enforced) and survive page refreshes, app restarts, and projector re-launches. Selected target monitor persists in `gbd_selected_monitor_v1`.
- **Pre-Show Backup:**
  ```powershell
  Copy-Item "$env:APPDATA\com.grandbibdraw.app\grand_bib_draw.sqlite" "C:\Backups\bca_citraland_pre_show.sqlite"
  ```
- **Crash / Power-Loss Recovery:**
  - Every draw commits a `pending_confirmation` snapshot to SQLite *before* any stage animation begins.
  - On relaunch, `/stage` initializes safely into `WELCOME` (never auto-rolling stale numbers), and `/operator/draw` surfaces the unconfirmed winner so the operator can replay the exact persisted winner presentation or confirm/invalidate it without generating a second winner.

---

## 4. Event Day Readiness Checklist
- [ ] Workstation connected to continuous AC power / UPS; Windows sleep & notifications disabled.
- [ ] Secondary HDMI / DisplayPort output set to **Extend Desktop** at native **3840 × 2160 @ 60Hz** (or venue LED native 16:9 resolution).
- [ ] Open `/operator/settings`, verify **Stage Content & Branding** (`Title Line 1`, `Title Line 2`, and `Supporting Editorial Tagline`), and click **Save Changes**.
- [ ] Rehearse the full 6-scene choreography on `/operator/settings` using **`Preview Complete Sequence`** (dummy bib `000969` `PATRICIA WILSON` — creates zero DB records), verifying 60 FPS orbit, convergence, vertical lid lift, 3-card vertical reel (`000968` / `000969` / `000970`), progressive digit locking, and Hero Winner expansion.
- [ ] Before doors open: clear rehearsal/dummy participants if needed and import the official race start list CSV/XLSX on `/operator/participants`; verify leading-zero Bib formatting (`000969`) and eligible counts.
- [ ] Verify all prizes, quantities, and product images on `/operator/prizes`.
- [ ] In **Display Management**, select the secondary projector display and click **`LAUNCH PROJECTOR`**, confirming a pure borderless fullscreen stage with **`PROJECTOR: CONNECTED`** status in the CRM.
