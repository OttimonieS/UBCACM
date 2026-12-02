# MySQL Deployment & Operations Guide

**Application:** BCA × CitraLand Marathon 2026 (`Grand Bib Draw`)  
**Supported Database:** MySQL 8.0+ (`InnoDB` storage engine, `utf8mb4` charset, `utf8mb4_unicode_ci` collation)

---

## 1. MySQL Server Prerequisites

Ensure your MySQL 8.0+ instance has the following settings configured (`my.ini` on Windows or `mysqld.cnf` on Linux):

```ini
[mysqld]
character-set-server = utf8mb4
collation-server     = utf8mb4_unicode_ci
default-storage-engine = InnoDB
max_allowed_packet   = 64M
skip-name-resolve    = 1
```

> **Important:** `max_allowed_packet = 64M` (67,108,864 bytes) is recommended because `prizes.image_path` (`MEDIUMTEXT`) and `stage_state.payload_json` (`LONGTEXT`) store base64 prize assets and full multi-winner stage payloads exceeding 330 KB+.

### Create Database & Least-Privilege Application User

Connect to MySQL as an administrative user and run:

```sql
CREATE DATABASE citraland_marathon
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- Replace host pattern ('localhost', '127.0.0.1', or app subnet) and strong password before use.
CREATE USER 'marathon_app'@'%' IDENTIFIED BY '<STRONG_RANDOM_PASSWORD>';

GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES
  ON citraland_marathon.* TO 'marathon_app'@'%';

FLUSH PRIVILEGES;
```

---

## 2. Configuration Precedence & Environment Variables

Both **`central_server.exe`** and **`grand-bib-draw.exe`** share `MySqlConfig::from_args_and_env()`.

### Configuration Keys

| Setting | CLI Flag (`central_server.exe`) | Environment Variable | Default / Notes |
|---|---|---|---|
| Database Engine | `--db-type` | `DB_TYPE` | Must be `mysql` (default). Non-`mysql` values fail startup cleanly. |
| Connection URI | `--database-url` | `DATABASE_URL` | e.g. `mysql://user:pass@127.0.0.1:3306/citraland_marathon` |
| Host (discrete) | `--db-host` | `DB_HOST` | `127.0.0.1` |
| Port (discrete) | `--db-port` | `DB_PORT` | `3306` |
| Schema (discrete) | `--db-name` | `DB_NAME` | Required unless `DATABASE_URL` is set |
| User (discrete) | `--db-user` | `DB_USER` | Required unless `DATABASE_URL` is set |
| Password (discrete) | *(none — env/.env only)* | `DB_PASSWORD` | Keep out of CLI process arguments in production |
| TLS Mode | `--db-ssl-mode` | `DB_SSL_MODE` | `PREFERRED` (`DISABLED`, `PREFERRED`, `REQUIRED`, `VERIFY_CA`, `VERIFY_IDENTITY`) |
| Min / Max Pool Size | `--db-pool-max` | `DB_POOL_MIN` / `DB_POOL_MAX` | Defaults: `2` / `16` (clamped `1..=32` / `pool_min..=100`) |
| Acquire Timeout | *(env only)* | `DB_ACQUIRE_TIMEOUT_SECS` | `10` seconds (`2..=60`) |
| Startup Retry Window | `--wait-db-secs` | `DB_WAIT_SECS` | `15` seconds (`0..=120`) |
| App Data Directory | `--data-dir` | `GBD_DATA_DIR` | Stores `.server_secret`, `.env`, and default backups |
| Backup Directory | `--backup-dir` | `GBD_BACKUP_DIR` | `<data_dir>/backups` |
| HTTP Bind & Port | `--host`, `--port` | `GBD_HOST`, `GBD_PORT` | `0.0.0.0`, `8787` |
| Frontend Bundle Dir | `--static-dir` | `GBD_STATIC_DIR` | Auto-discovers `dist/` or uses Tauri embedded assets |

### Recommended Production `.env` File Setup

Place a restricted `.env` file alongside the executable directory OR inside the data directory:
- Windows Desktop (`grand-bib-draw.exe`): `%APPDATA%\com.drawing.app\.env`
- Central Server (`central_server.exe`): `%APPDATA%\com.drawing.app\.env` or same folder as `central_server.exe`

Example `.env` template:

```dotenv
DB_TYPE=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=citraland_marathon
DB_USER=marathon_app
DB_PASSWORD=<STRONG_RANDOM_PASSWORD>
DB_SSL_MODE=PREFERRED
DB_POOL_MIN=2
DB_POOL_MAX=20
DB_ACQUIRE_TIMEOUT_SECS=10
```

> Note: Existing environment variables take precedence over `.env` values (`load_dotenv_file_if_present`). Never commit `.env` or `.server_secret` to source control.

---

## 3. Provisioning the Initial `SUPER_ADMIN`

### Option A — Dedicated CLI Command (Recommended)

```powershell
.\central_server.exe bootstrap-super-admin `
  --username sysadmin `
  --generate-temp `
  --name "Event System Administrator"
```

This connects to MySQL, runs any pending SQLx migrations (`src-tauri/migrations/mysql/`), provisions the `SUPER_ADMIN` account with a CSPRNG temporary password requiring rotation on first login, prints a credential-free JSON summary (including the generated one-time password only on first creation), logs `BOOTSTRAP_SUPER_ADMIN`, and exits `0`.

### Option B — Environment Variables on First Launch

Set `GBD_SUPER_ADMIN_USERNAME`, `GBD_SUPER_ADMIN_PASSWORD` (min 10 chars), and optionally `GBD_SUPER_ADMIN_NAME` before launching `central_server.exe` or `grand-bib-draw.exe` when `count_super_admins() == 0`. Clear those variables immediately afterward.

---

## 4. Running Central Server & Verifying Health

1. Start the standalone server:
   ```powershell
   .\central_server.exe --host 0.0.0.0 --port 8787
   ```
   Startup JSON emitted to `stdout` reports `"status": "listening"`, `db_type: "mysql"`, `db_host`, `db_port`, `db_name`, `data_dir`, and `backup_dir` (never passwords).

2. Check unauthenticated health & DB integrity:
   ```powershell
   curl.exe -s http://127.0.0.1:8787/api/health
   ```
   Confirm `"status": "ok"`, `"database": { "ok": true, "foreign_key_violations": 0, "schema_version": 3 }`.

3. Sign in at `/system-admin` as `SUPER_ADMIN` and inspect **Database & Integrity Monitor** (`/api/admin/database`) to confirm:
   - `database_type`: `MySQL 8.x (InnoDB)`
   - `foreign_keys_enabled`: `true`
   - `total_tables`: `14`
   - All `table_counts` match expected post-migration totals (see `MYSQL_DATA_MIGRATION_PLAN.md` before executing the one-time SQLite-to-MySQL data import).

---

## 5. Backups & Maintenance

- On startup and every `GBD_BACKUP_INTERVAL_SECS` (default `600s`), `Database::create_backup` exports a consistent `REPEATABLE READ` `.sql` logical snapshot into `GBD_BACKUP_DIR`.
- Operators and `SUPER_ADMIN` can trigger immediate backups via `POST /api/backups` or `POST /api/admin/database/backup`.
- Expired `idempotency_keys` (>24h) are pruned on startup and on the periodic background ticker.
