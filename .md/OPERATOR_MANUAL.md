# BCA × CitraLand Marathon — Live Event Operator Manual

## 1. Overview
This manual covers pre-event setup, Pure Fullscreen Projector lifecycle management, Stage Content & Branding customization, Orbit-to-Reveal choreography tuning, and live stage execution for **BCA × CitraLand Marathon — The Grand Draw: Orbit to Reveal**. The operator console provides five dedicated CRM pages while `/stage` renders a pure, borderless, distraction-free 4K audience projector display.

---

## 2. Pure Fullscreen Projector & Operator Display Management
The `/stage` audience projector is a dedicated, borderless stage display with **zero** audience-facing administrative buttons, navigation links, fullscreen/mute/help overlays, or debug banners. All display lifecycle and presentation controls live exclusively inside the Operator Console:

1. **Physical Connection:** Connect the secondary HDMI / DisplayPort output to the venue **4K (`3840 × 2160`)** or **1080p (`1920 × 1080`)** projector / LED wall processor in **Extend Desktop** mode.
2. **Display Management Panel (`/operator/draw` & `/operator/settings`):**
   - **Target Projector Display Monitor:** Click **Detect Displays** and select the target monitor from the dropdown (shows monitor name, native resolution such as `3840 × 2160`, DPI scale factor, and `[PRIMARY]` vs `[SECONDARY / PROJECTOR]` role).
   - **LAUNCH PROJECTOR:** Opens the dedicated `/stage` window directly on the selected monitor with native Tauri borderless fullscreen (`decorations: false`, `fullscreen: true`). If already open, brings the projector window to focus and enforces fullscreen on the selected display.
   - **CLOSE PROJECTOR:** Cleanly closes the `/stage` projector window from the CRM without affecting the Operator Console or active database state.
   - **PREVIEW STAGE / REFRESH DISPLAY / RECONNECT DISPLAY:** Secondary controls to inspect the stage, force a state/layout re-sync, or re-establish the cross-window heartbeat (`Connected`, `Launching`, `Disconnected`, `Closing`, `Error`).
   - **Presentation State Controls:** Safely transition the idle projector between **Welcome Screen**, **Prize Intro / Box Ready**, and **Final Ceremony** (automatically locked while an active draw is in flight).

---

## 3. Step 01 — Participant Management (`/operator/participants`)
- **Initial 1,000 Dummy Runners:** On a fresh database, 1,000 marathon participants (`000001`–`001000`) are pre-seeded automatically for immediate rehearsal. Click **`+ 1,000 Dummy Runners`** at any time to generate 1,000 test runners, or use **Clear All** before importing your official race start list.
- **Manual Runner Entry:** Enter **Bib Number** (stored strictly as text so leading zeros like `000969` or `000007` are preserved), **Full Name**, **Running Category**, and **Eligibility Status**, then click **Add Participant**.
- **Bulk CSV / XLSX Import:** Click **Import CSV / XLSX**, verify **Column Field Mapping**, inspect both **Valid Rows** and **Invalid / Duplicate Rows** tabs, and click **Confirm Import**.

---

## 4. Step 02 — Prize Selection & Real-Time 3D Prize Orbit (`/operator/prizes`)
The CRM **Prize Selection** database table (`prizes`) is the **single authoritative source of truth** for the projector's 3D Rotating Prize Carousel on `/stage`. Every active showcase prize (`status = 'active'`) renders as **one** 3D portrait card in the projector's orbit (winner quantity is shown as a card badge such as `×5` / `5 WINNERS`, never duplicated into multiple cards).

1. **Header Telemetry & Real-Time Sync Status:**
   - **`ACTIVE SHOWCASE PRIZES: N`:** Displays the exact number of active prizes currently revolving on the projector's 3D Prize Orbit.
   - **Projector Sync Status Badge:** Reflects real projector revision acknowledgements (`PROJECTOR SYNCED`, `SYNCHRONIZING...`, `PROJECTOR DISCONNECTED`, or `SYNC FAILED`).
2. **Add Prize (`+ Add Prize`):**
   - Configure **Prize Name**, **Tier** (`Grand Prize`, `Tier 03`, `Tier 02`, `Tier 01`), **Winner Quantity**, **Display Order**, **Showcase Status** (`Active in 3D Orbit` vs `Archived / Hidden`), **Description**, **Product Photo**, and **Fallback Icon**.
   - Saving immediately persists the record and broadcasts `prizes:updated` so the projector's 3D orbit adds the new card and recalculates orbital spacing (`2π / N`) in real time without restarting `/stage`.
3. **Edit Prize (`Edit`):**
   - Updating name, tier, winner quantity, description, photo, display order, or showcase status immediately updates the corresponding 3D orbit card in place while preserving smooth orbital rotation.
4. **Reorder Orbit Sequence (`Move Up` / `Move Down`):**
   - Each card displays its **`ORDER #N`** badge and up/down controls to adjust `display_order`. Reordering immediately updates the card sequence around the 3D orbit.
5. **Delete vs. Archive Prize (`Delete` / `Archive` & `IN 3D ORBIT` Toggle):**
   - **Unused Prize (`0` historical draws):** Permanently deleted from the database and immediately removed from the 3D orbit (`"Prize removed from the active showcase."`).
   - **Prize with Historical Draws (`> 0` draws):** Automatically **Archived** (`status = 'archived'`) rather than hard-deleted so all historical winner records and audit logs remain 100% intact while removing the card from the active 3D orbit. Use the **`Show Archived`** toggle to inspect or restore archived prizes at any time.
   - **Active Draw Protection:** A prize cannot be deleted or archived while its draw is actively running or `pending_confirmation` (`"Cannot delete or archive this prize while its draw is actively in progress."`).
6. **Prepare Draw (`PREPARE DRAW`):**
   - Click a prize card to inspect it in the right-hand details panel *(selecting a card never starts a draw)*.
   - Click **`PREPARE DRAW`** to place the **closed 3D BCA Gift Box** on the projector (`DRAW_PREPARATION`) and open **Live Draw Control**.

---

## 5. Step 03 — Live Draw Control (`/operator/draw`)
1. Verify the **Display Management** badge reads **`PROJECTOR: CONNECTED`** and the stage shows the closed Grand Gift Box (`BOX READY`).
2. Click **`START DRAW`**:
   - The secure CSPRNG engine selects and persists **one** `pending_confirmation` winner **before** animation starts, and freezes an `animationSettingsSnapshot` for the draw.
   - Stage executes the continuous **Organic 3D Orbit → Three Static Tickets → Single Progressive Digit Reveal** sequence:
     - **`COUNTDOWN`** (`3 → 2 → 1`)
     - **`BOX_ANIMATION` (Organic 3D Orbit → Convergence → Shake):** A bounded pool of unique participant bib cards (`12–18` in Performance mode, `20–28` in Balanced mode, `28–36` in High 4K mode) orbits around the central Gift Box on varied 3D inclined planes with true 3D perspective depth (`ORBIT_PERSPECTIVE_FOCAL_LENGTH = 1150`), passing both behind and in front of the box without side bunching, then spirals into the box throat before the floating lid snaps shut and shakes.
     - **`BOX_REVEAL` (Lid Opening → Three Static Tickets):** The Gift Box lid pops off with a restrained golden flash, presenting **three static marathon bib tickets** arranged vertically (`000968` top `PREVIOUS BIB`, `000969` center `ACTIVE DRAW TICKET` with poised `• • • • • •` digits, `000970` bottom `NEXT BIB`).
     - **`NUMBER_SELECTION` (Single Progressive Digit Reveal):** All three card bodies remain 100% stationary (zero full-card slot scrolling). Inside the center active card, only the individual digit columns spin and lock sequentially one-by-one from left to right (`0 • • • • •` → `0 0 • • • •` → `0 0 0 • • •` → `0 0 0 9 • •` → `0 0 0 9 6 •` → `0 0 0 9 6 9`), with strictly one active spinning digit column at a time.
     - **`WINNER_REVEAL` (Final Hero Winner Card):** Flanking `PREVIOUS` and `NEXT` cards fade out as the active center card expands under a golden spotlight showing `THE WINNER IS`, `000969`, Runner Name, Category, Prize Name, and `CONGRATULATIONS!`.
3. Click **`CONFIRM WINNER`** if verified, or **`Invalidate & Redraw`** with an audit reason if absent/disqualified, then click **`NEXT DRAW`**.

---

## 6. Step 04 — Winners Ledger (`/operator/winners`)
- Search/filter `confirmed`, `pending_confirmation`, and `invalidated` draw records, export official `.xlsx` reports, and manage runner multi-win exclusion rules.

---

## 7. Step 05 — Presentation Settings, Stage Branding & Choreography (`/operator/settings`)
Open **05 Presentation & Animation** to manage projector displays, customize event branding, and tune all choreography parameters:

### A. Stage Content & Branding (`Presentation Settings → Stage Content & Branding`)
- **Title Line 1 (Upper White Headline):** Default `GRAND`. Rendered in `Barlow Condensed` ExtraBold (`800`) uppercase.
- **Title Line 2 (Lower Gradient Headline):** Default `BIB DRAW`. Rendered with the signature BCA × CitraLand gold-to-teal stage gradient and staggered editorial indent.
- **Quick Title Presets:** One-click presets for `GRAND / BIB DRAW`, `MARATHON / LUCKY DRAW`, and `THE GRAND / PRIZE DRAW`.
- **Automatic Responsive 4K Typography (`computeHeadlineTypography`):** Standard titles render at the full `220px` hero scale; longer custom titles automatically scale font size (`68px–220px`) and line-2 indent so headlines never clip, wrap awkwardly, or collide with the 3D Prize Carousel.
- **Supporting Editorial Tagline (`Manrope` Medium):** Default `Every runner has a chance. Official BCA × CitraLand Marathon Draw.` Rendered in `Manrope` Medium (`500`, `26px/1.52`, `-0.012em` tracking, `#d6e4f0` soft cloud-white) for crisp 4K legibility. Includes a **`Tagline: VISIBLE / HIDDEN`** toggle and automatically collapses when empty.
- **Live Synchronization & Persistence:** Edits preview immediately in the embedded 16:9 stage and sync live to `/stage` via `stageSync` without interrupting active draws. Clicking **Save Changes** persists branding to SQLite (`draw_settings.animation_config_json`) and `localStorage`.

### B. Choreography & 3D Prize Carousel Settings
- **1. Orbit & Convergence Settings:** `Orbit Duration` (`4–20s`), `Orbit Speed` (`25–250%`), `Orbit Radius`, `Orbit Direction` (`Clockwise` / `Counterclockwise`), `Bib Card Density` (`16–72`), and `Convergence Duration` (`1–5s`).
- **2. Vertical Gift Box Settings:** `Box Shake Duration`, `Box Shake Intensity` (`0–100%`), `Box Opening Duration`, and `Box Light Intensity` (`0–100%`).
- **3. Vertical Three-Card Reel Settings:** `Reel Spin Duration` (`3–20s`), `Reel Speed`, `Reel Acceleration`, `Reel Deceleration`, `Reel Card Height`, `Card Transition Duration`, and hardware-locked `Visible Cards: 3` (`PREVIOUS` / `ACTIVE` / `NEXT`).
- **4. Individual Digit Reveal Settings:** `Digit Reveal Interval` (`120–1000ms`, default `350ms`), `Digit Spin Duration`, `Digit Lock Duration`, `Reveal Direction` (`Left to Right` / `Right to Left`), and `Final Winner Hold Duration`.
- **5. Final Winner Reveal & 4K Output:** `Winner Card Entrance Duration`, `Spotlight Transition Duration`, `Gold Particle Intensity`, `Celebration Duration`, `Rendering Quality` (`Performance` / `Balanced` / `High 4K`), `Particle Density`, and `Background Atmospheric Particles`.
- **6. Welcome Screen 3D Rotating Prize Carousel:** `Prize Orbit Speed`, `Prize Orbit Transition Duration`, `Front Highlight Hold Duration` (default `2.0s`), `Front Card Scale`, `Back Card Scale`, `Orbit Horizontal Radius`, and `Orbit Vertical Depth`.
- **6B. Grand Prize Animation (3D Prize Orbit Spotlight):** `Enable Grand Prize Special Animation` (default `ENABLED`), `Grand Prize Hold Duration` (default `4.0s`), `Grand Prize Scale Multiplier` (default `1.15x`), `Gold Spotlight Intensity` (default `85%`), `Gold Ring Effect Intensity` (default `75%`), `Gold Particle Intensity` (default `70%`), `Card Entrance Duration` (default `0.75s`), `Light Sweep Duration` (default `0.90s`), and `Grand Prize Exit Duration` (default `0.70s`).
- **Non-Destructive Live Previews:** Click **`Preview Complete Sequence`**, **`Preview Animation (Reel & Digits)`**, **`Preview Orbit & Intake`**, **`Preview Vertical Box Open`**, **`Preview Welcome Screen Prize Orbit`**, or **`Preview Grand Prize Animation`** — zero real draws or database winner records are created.
