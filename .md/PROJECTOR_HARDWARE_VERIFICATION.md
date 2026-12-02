# External Projector & Display Hardware Verification Checklist

**Application:** BCA × CitraLand Marathon 2026 (`Grand Bib Draw`)  
**Status Rule:** Physical projector checks **REQUIRES PHYSICAL VERIFICATION** on actual venue HDMI/LED hardware; do **not** check `PASS` from headless browser runs.

---

## 1. Resolution, Aspect Ratio & Windows Display Rules

- [ ] **Windows Display Identification (`Display Settings -> Identify`):** Confirm Primary Display = Operator laptop (`Display 1`) and External Projector/LED Processor = Secondary Display (`Display 2`). Record Display mode (`Extend these displays`, **never** `Duplicate` if resolutions differ).
- [ ] **Full HD `1920×1080` Validation (`16:9`):** Verify Windows reports native `1920×1080` (`60 Hz`), `Scale: 100%`, and [`DisplayManagementPanel`](file:///c:/Users/zeusd/PWA/UBCACM/src/components/operator/DisplayManagementPanel.tsx) displays `1920 × 1080` and `(16:9)` with no warning.
- [ ] **4K `3840×2160` Validation (where supported):** Confirm HDMI 2.0+ cable/LED scaler reports `3840×2160` (`60 Hz`) and [`DisplayManagementPanel`](file:///c:/Users/zeusd/PWA/UBCACM/src/components/operator/DisplayManagementPanel.tsx) shows `3840 × 2160` `(16:9)`. Do **not** force `3840×2160` on hardware capped at `1080p`.
- [ ] **Aspect Ratio Warning Verification:** Confirm that if an external display uses a non-16:9 hardware mode (e.g., `1920×1200` `16:10` or `1024×768` `4:3`), [`DisplayManagementPanel`](file:///c:/Users/zeusd/PWA/UBCACM/src/components/operator/DisplayManagementPanel.tsx) displays the exact detected ratio + `[data-testid="projector-aspect-warning"]` instead of hardcoding `16:9`.
- [ ] **Run Diagnostic Script:** Execute [`04_verify_venue_network.ps1`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/scripts/04_verify_venue_network.ps1) on Projector PC and record `[5] Connected Display Hardware Check` lines verbatim.

---

## 2. Borderless Fullscreen & Stage Room Visual Verification

Perform each test visually on the actual venue screen / LED wall (not laptop preview alone):

- [ ] **Multi-Monitor Positioning:** Confirm `/stage` opens strictly on the venue projector screen with **no** Windows taskbar, **no** window title bar, **no** scrollbars, and **zero** operator controls visible anywhere on stage.
- [ ] **Welcome Slideshow & Prize Showcase Movement:** Verify `MarathonBrandWelcomePage` typography & `OrbitalPrizeShowcasePage` move smoothly (`60 fps`, zero clipping at left/right edges, zero clipped prize images).
- [ ] **Single Draw Winner Card Sizing:** Run one isolated rehearsal draw -> verify 6 individual bib digit boxes render crisply without compression, winner full name + challenge badge (`5K`/`10K`/`21K`/`42K`) + prize name stay legible from the back of the venue.
- [ ] **Multiple Draw Winner Grid Layout:** Run one isolated 3-winner or 5-winner rehearsal draw -> verify full Winner Cards arrange symmetrically with proper top breathing room below the stage header, exact 6-digit uncompressed bib numbers, and full readable names.
- [ ] **Grand Prize Full-Screen Confetti:** Confirm Grand Prize celebration fires `5`-emitter full-viewport confetti smoothly across the physical `16:9` projector canvas without frame freezes or overflow clipping.
- [ ] **Final Ceremony Background & Entrance:** Switch to Final Ceremony -> confirm unified deep-navy diagonal-beam backdrop, BCA × CitraLand header logos, and winner summary cards render cleanly across the entire physical projector canvas.

---

## Hardware Sign-Off Log (Fill During Venue Rehearsal)

| Check | Measured Hardware Value | Operator Initials | Result (`PASS` / `FAIL`) |
|---|---|---|---|
| Projector Make / Link (HDMI/SDI/LED) | | | |
| Windows Active Mode (`Width×Height @ Hz`, Scale%) | | | |
| Display Management Reported Aspect & Warning Check | | | |
| Multi-Draw & Grand Confetti Visual Sign-Off | | | |
