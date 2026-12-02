# Windows Central Server & MySQL 8.0.46 Setup Guide

**Application:** BCA × CitraLand Marathon 2026 (`Grand Bib Draw`)  
**Scope:** Production setup for the dedicated Windows **Central Server PC** hosting both **MySQL `8.0.46`** and **`central_server.exe`**.  
**Architecture Rule:** Bind MySQL strictly to `127.0.0.1:3306` on the Central Server PC. All client PCs (Operator, Projector/Stage, Display) connect strictly through Central Server HTTP + WebSocket on TCP port `8787` — **never directly to MySQL port `3306`**.

---

## 1. Windows Host Prerequisites

1. **Operating System:** Windows 10/11 Pro x64 or Windows Server 2019/2022 x64 (AC power, Sleep & Hibernate set to **Never** during event day).
2. **Directories to Create (Administrators & Service Account Only):**
   - `C:\GrandBibDraw\central_server\` (holds `central_server.exe`, `sqlite_to_mysql_migrator.exe`, `dist\`)
   - `C:\GrandBibDraw\scripts\` (PowerShell & SQL scripts from [`deploy_package/scripts/`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/scripts))
   - `C:\ProgramData\GrandBibDraw\data\` (holds `.server_secret`)
   - `C:\ProgramData\GrandBibDraw\backups\` (holds automatic & manual `.sql` backups)
   - `C:\ProgramData\GrandBibDraw\logs\` (holds daily rotated stdout/stderr logs from `02_start_central_server_watchdog.ps1`)
   - Restrict NTFS permissions on `C:\ProgramData\GrandBibDraw\` (remove non-admin `Users` Read access so `.server_secret` and `.env` remain private).

---

## 2. Install & Configure MySQL `8.0.46` on Windows

1. **Install MySQL Community Server `8.0.46` (x64)** via MySQL Installer for Windows (**Server Only**).
2. **Windows Service Auto-Start:**
   - Service Name: `MySQL80`
   - Startup Type: `Automatic (Delayed Start)` or `Automatic`:
     ```powershell
     Set-Service -Name MySQL80 -StartupType Automatic
     Start-Service -Name MySQL80
     ```
3. **Configure `my.ini` (typically `C:\ProgramData\MySQL\MySQL Server 8.0\my.ini`):**
   Ensure the `[mysqld]` section specifies:
   ```ini
   [mysqld]
   port=3306
   bind-address=127.0.0.1
   default_storage_engine=InnoDB
   character-set-server=utf8mb4
   collation-server=utf8mb4_unicode_ci
   max_allowed_packet=64M
   ```
   Restart `MySQL80` after saving `my.ini`:
   ```powershell
   Restart-Service -Name MySQL80 -Force
   ```

---

## 3. Provision Database & Least-Privilege Application User

Execute [`01_provision_mysql_windows.sql`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/scripts/01_provision_mysql_windows.sql) on `127.0.0.1:3306` as MySQL `root` (replacing `<CHANGE_ME_STRONG_APP_PASSWORD>` with a generated strong password first):

```powershell
mysql --protocol=TCP -h 127.0.0.1 -P 3306 -u root -p < C:\GrandBibDraw\scripts\01_provision_mysql_windows.sql
```

This creates:
- Schema: `citraland_marathon` (`CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
- Accounts: `'marathon_app'@'127.0.0.1'` and `'marathon_app'@'localhost'` (cannot log in from remote LAN PCs)
- Least-privilege grants: `SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES` strictly on `citraland_marathon.*` (zero `SUPER`, zero access to `mysql.*` or `sys.*`).

---

## 4. Secure Environment & `.server_secret` Configuration

1. Copy [`deploy_package/config/.env.template`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/config/.env.template) to `C:\ProgramData\GrandBibDraw\.env`.
2. Fill in `DB_PASSWORD=<STRONG_GENERATED_PASSWORD>`. Never store plaintext passwords in command-line scripts, shortcut arguments, or frontend files.
3. Preserve `.server_secret` inside `C:\ProgramData\GrandBibDraw\data\.server_secret` if migrating an existing dataset so existing session signing keys stay valid (only copy to another host if running a standby desktop mirror sharing sessions; pure browser clients do **not** read `.server_secret`).
4. Central Server configuration options parsed automatically from `.env`, environment variables, or CLI flags ([`mysql_config.rs`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/src/mysql_config.rs), [`central_server.rs`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/src/bin/central_server.rs)):
   - `DB_TYPE=mysql` (required; binary refuses SQLite fallback)
   - `DB_HOST=127.0.0.1`, `DB_PORT=3306`, `DB_NAME=citraland_marathon`, `DB_USER=marathon_app`, `DB_PASSWORD=...`
   - `DB_SSL_MODE=PREFERRED`, `DB_POOL_MIN=2`, `DB_POOL_MAX=16`, `DB_ACQUIRE_TIMEOUT_SECS=10`, `DB_WAIT_SECS=15`
   - `GBD_HOST=0.0.0.0`, `GBD_PORT=8787`, `GBD_DATA_DIR=C:\ProgramData\GrandBibDraw\data`, `GBD_BACKUP_DIR=C:\ProgramData\GrandBibDraw\backups`, `GBD_STATIC_DIR=C:\GrandBibDraw\central_server\dist`, `GBD_BACKUP_INTERVAL_SECS=600`

---

## 5. Windows Defender Firewall Configuration

Run [`03_configure_venue_firewall.ps1`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/scripts/03_configure_venue_firewall.ps1) in an elevated PowerShell window:
- Opens inbound **TCP `8787`** on `Private` / `Domain` profiles for HTTP API (`/api/*`) and WebSocket (`/ws`).
- Adds an explicit **Block Inbound TCP `3306`** rule across all interfaces so MySQL is never accidentally exposed to venue Wi-Fi/LAN clients while `127.0.0.1` loopback remains intact.

---

## 6. Central Server Startup, Auto-Verification & Crash Recovery

1. **Startup & Auto-Restart Watchdog:**
   Run [`02_start_central_server_watchdog.ps1`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/scripts/02_start_central_server_watchdog.ps1):
   - Verifies Windows `MySQL80` service is `Running` (starts it if stopped).
   - Loads `C:\ProgramData\GrandBibDraw\.env`.
   - Starts `central_server.exe` on `0.0.0.0:8787` serving [`dist/`](file:///c:/Users/zeusd/PWA/UBCACM/dist).
   - Automatic SQLx startup runs pending migrations and prints JSON telemetry (`status: "listening"`, `db_type: "mysql"`, `lan_urls`).
   - Appends daily logs to `C:\ProgramData\GrandBibDraw\logs\central_server_YYYYMMDD.out.log` and `.err.log`.
   - Automatically restarts `central_server.exe` with exponential backoff (`2s..15s`) on unexpected exit; stops cleanly on `exitCode = 0`.
2. **Optional Windows Task Scheduler Auto-Boot:**
   Register `02_start_central_server_watchdog.ps1` as an `At startup` scheduled task (`SYSTEM` or dedicated service account, `Restart on failure`) if unattended boot recovery is required.
3. **Database Health Check Verification:**
   ```powershell
   Invoke-RestMethod http://127.0.0.1:8787/api/health
   ```
   Confirm `status: "ok"`, `database.ok: true`, and `database.foreign_key_violations: 0`.
