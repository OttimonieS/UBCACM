# Physical Network, Live Monitor & Recovery Acceptance Checklist

**Application:** BCA × CitraLand Marathon 2026 (`Grand Bib Draw`, `4.1.2`)  
**Rule:** Automated single-host recovery runs in [`tests/test_phase5_2_recovery.mjs`](file:///c:/Users/zeusd/PWA/UBCACM/tests/test_phase5_2_recovery.mjs) and LAN interface binding tests in [`tests/test_phase5_1_lan_and_installer.mjs`](file:///c:/Users/zeusd/PWA/UBCACM/tests/test_phase5_1_lan_and_installer.mjs) validate software recovery logic cleanly, while multi-PC venue checks remain **`REQUIRES PHYSICAL VERIFICATION`** until executed across separate venue hardware.

---

## 1. Central Server Address Configuration (Client PCs)

Run [`04_verify_venue_network.ps1`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/scripts/04_verify_venue_network.ps1) and verify on Operator PC, Projector PC, and Display PC:
- [ ] Separate **Central Server LAN IPv4 / Host** (`server-config-host-input`) and **API & WS Port** (`server-config-port-input`) accept `<SERVER_LAN_IP>` and `8787` without touching login credentials or source code.
- [ ] Click **Tes Koneksi (HTTP + WS)** (`server-config-test-btn`) -> confirm result reports both `HTTP Health (<ms>)` **and** `WebSocket Sync (<ms>) Siap`.
- [ ] Test negative case (wrong port e.g. `8799` or wrong IP) -> confirm clear connection failure message displays (`Gagal terhubung: ...`) without crashing UI.
- [ ] Confirm `03_configure_venue_firewall.ps1` has been applied on Central Server PC and verify from Operator PC that TCP `3306` is **blocked** (`Test-NetConnection <SERVER_IP> -Port 3306` -> `TcpTestSucceeded : False`), while TCP `8787` succeeds (`TcpTestSucceeded : True`).

---

## 2. Live Monitor & Click-to-Celebrate Verification (Physical Operator PC -> Physical Projector PC)

- [ ] **Projector Registration:** Open `http://<SERVER_IP>:8787/stage` on Projector PC -> within 3 seconds Operator Control Room updates to `Projector: Connected` (`data-projector-connected="true"`) automatically.
- [ ] **Heartbeat Stability:** Confirm Control Room remains `Connected` across >30 seconds (confirming 2.5s `stage.pong` heartbeats across venue switch/Wi-Fi).
- [ ] **Disconnected State:** Unplug Ethernet / close browser on Projector PC -> Operator Control Room transitions cleanly to `Projector: Disconnected` (`data-projector-connected="false"`).
- [ ] **Automatic Reconnection:** Reconnect Projector PC Ethernet / reopen `/stage` -> Operator Control Room recovers to `Projector: Connected` automatically.
- [ ] **Control Room Preview Synchronization:** Prepare Draw / Open Box / Final Ceremony from Operator PC -> verify identical scene state between Control Room miniature monitor and physical Projector screen (`1920×1080` or `3840×2160` 16:9).
- [ ] **Click-to-Celebrate (Zero Duplicate Confetti):** On Operator PC during `WINNER_CONFIRMED`, click directly on the Live Stage Monitor preview -> verify full-screen confetti bursts **on the physical Projector PC** (with localized ripple feedback on Operator Monitor).

---

## 3. Venue Rehearsal Recovery Scenarios (Perform Before Doors Open Only)

| # | Recovery Scenario | Automated Isolated Sim (`test_phase5_2_recovery.mjs`) | Physical Venue Rehearsal (`REQUIRES PHYSICAL VERIFICATION`) |
|---|---|---|---|
| R1 | Disconnect Operator PC Ethernet 10s -> Reconnect | `PASS` (verified on `4.1.2`) | `[ ]` Verify `Live Sync` & `Projector: Connected` auto-recover |
| R2 | Disconnect Projector PC Ethernet 10s -> Reconnect | `PASS` (verified on `4.1.2`) | `[ ]` Verify Disconnected -> Connected transition on Operator PC |
| R3 | Close & reopen `/stage` browser on Projector PC | `PASS` (verified on `4.1.2`) | `[ ]` Verify `/stage` restores active scene & winner from MySQL `stage_state` |
| R4 | Kill & watchdog-restart `central_server.exe` on Server PC | `PASS` (verified on `4.1.2`) | `[ ]` Verify all client PCs reconnect within 5s with valid sessions |
| R5 | Restart `MySQL80` service while `central_server.exe` runs | `PASS` (WSL2 MySQL restart verified on `4.1.2`) | `[ ]` Verify `/api/health` returns `database.ok: true` cleanly on Windows `MySQL80` |
| R6 | Close & reopen Tauri Desktop (`4.1.2` MSI-unpacked `grand-bib-draw.exe`) | `PASS` (verified on `4.1.2`) | `[ ]` Verify login & confirmed winner counts remain intact |
| R7 | Verify confirmed winners match pre-fault total (`0` lost records) | `PASS` (`6 / 6` exact BIB match) | `[ ]` Confirm exact count & BIB match |
