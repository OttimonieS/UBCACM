# SQLite-to-MySQL Migration Tool User Guide

**Binary Crate:** [`migration_tool/`](file:///c:/Users/zeusd/PWA/UBCACM/migration_tool/Cargo.toml) (`sqlite-to-mysql-migrator`)  
**Binary Name:** `sqlite_to_mysql_migrator`

The migration utility is isolated from the production `src-tauri` backend so that production `central_server.exe` and `grand-bib-draw.exe` carry zero SQLite dependencies (`rusqlite` exists strictly inside `migration_tool/`).

---

## 1. Building and Unit Testing

```powershell
# Build debug CLI binary
cargo build --manifest-path migration_tool\Cargo.toml --bin sqlite_to_mysql_migrator

# Run standalone offline unit tests
cargo test --manifest-path migration_tool\Cargo.toml
```

Executable path after build: `migration_tool\target\debug\sqlite_to_mysql_migrator.exe`.

---

## 2. Subcommands Overview

| Command | Purpose | Mutates SQLite? | Mutates Target MySQL? |
| :--- | :--- | :---: | :---: |
| `snapshot` | Uses SQLite Online Backup API (`SQLITE_OPEN_READ_ONLY`) to capture a consistent `.sqlite` snapshot (merging WAL frames) + `.server_secret.snapshot`, runs `PRAGMA integrity_check` & `foreign_key_check`, and records SHA-256 checksums. | **No** | N/A |
| `inspect` | Reads an existing `.sqlite` file or frozen snapshot cleanly and prints schema, row counts, indexes, FKs, and `schema_migrations`. | **No** | N/A |
| `dry-run` | Connects to target MySQL, optionally applies SQLx schema migrations (`--apply-migrations`), runs all pre-flight checks (`utf8mb4_unicode_ci` collisions, capacity, timestamps, JSON, FK graph, `max_allowed_packet`), executes full transfer inside a transaction, and executes **ROLLBACK**. | **No** | **No** (rolled back; `--apply-migrations` creates empty tables if used on fresh DB) |
| `migrate` | Executes all pre-flight checks and commits data into MySQL in strict foreign-key topological order inside a single transaction with `FOREIGN_KEY_CHECKS = 1`, initializing `receipt_sequences`. Refuses non-empty targets unless explicitly `--truncate-target --confirm-target-db <EXACT_NAME>`. | **No** | **Yes** |
| `validate` | Compares SQLite snapshot vs MySQL across all 12 operational tables: row counts, primary key sets, microsecond-precision timestamps, field-by-field row digests, SHA-256 payload checksums, `JSON_VALID()`, MySQL FK orphan scans, `receipt_sequences`, and `_sqlx_migrations`. | **No** | **No** |

---

## 3. CLI Flags & Configuration Precedence

Common options supported across commands (see [`migration_tool/src/main.rs`](file:///c:/Users/zeusd/PWA/UBCACM/migration_tool/src/main.rs) and [`migration_tool/src/config.rs`](file:///c:/Users/zeusd/PWA/UBCACM/migration_tool/src/config.rs)):

- **Source / Snapshot:**
  - `--source <PATH>`: Production SQLite path (defaults to `%APPDATA%\com.drawing.app\grand_bib_draw.sqlite`).
  - `--secret <PATH>`: Companion `.server_secret` file (defaults alongside `--source`).
  - `--out-dir <DIR>`: Snapshot destination folder (default `migration_artifacts/sqlite_snapshot`).
  - `--snapshot <PATH>`: Frozen snapshot file used by `inspect`, `dry-run`, `migrate`, and `validate` (auto-resolves from `migration_artifacts/sqlite_snapshot/LATEST_SNAPSHOT.txt` if omitted).
- **Target MySQL Connection:**
  - `--database-url <MYSQL_URL>` or `DATABASE_URL` env var (`mysql://user:pass@host:port/database`). Passwords are always redacted (`:***@`) in console errors and reports.
  - Or discrete options: `--db-host` (`DB_HOST`), `--db-port` (`DB_PORT`), `--db-name` (`DB_NAME`), `--db-user` (`DB_USER`), `--db-ssl-mode` (`DB_SSL_MODE`: `DISABLED`, `PREFERRED`, `REQUIRED`, `VERIFY_CA`, `VERIFY_IDENTITY`), and `DB_PASSWORD` env var.
- **Execution & Safety:**
  - `--apply-migrations`: Runs SQLx migrations from `src-tauri/migrations/mysql` before validation/import.
  - `--verify`: Automatically runs full post-migration `validate` at the end of `migrate`.
  - `--truncate-target`: Clears operational target tables in reverse FK order before import. Requires `--confirm-target-db <EXACT_DATABASE_NAME>` matching the configured target schema name, is blocked during `--dry-run`, and refuses protected database names (`citraland_marathon`, `citraland_marathon_prod`, `production`, `prod`, `mysql`, `sys`, `information_schema`, `performance_schema`).
  - `--report-out <PATH>`: Writes structured JSON report cleanly to disk.

---

## 4. Standard Operator Runbook Commands

```powershell
# 1. Capture read-only consistent snapshot of active WAL database + .server_secret
.\migration_tool\target\debug\sqlite_to_mysql_migrator.exe snapshot --out-dir migration_artifacts\sqlite_snapshot

# 2. Run pre-flight checks & transactional rollback dry-run against fresh target DB
$snap = Get-Content migration_artifacts\sqlite_snapshot\LATEST_SNAPSHOT.txt
.\migration_tool\target\debug\sqlite_to_mysql_migrator.exe dry-run `
  --snapshot $snap `
  --database-url $env:TARGET_MYSQL_URL `
  --apply-migrations `
  --report-out migration_artifacts\dry_run_report.json

# 3. Execute committed migration with integrated deep SHA-256 verification
.\migration_tool\target\debug\sqlite_to_mysql_migrator.exe migrate `
  --snapshot $snap `
  --database-url $env:TARGET_MYSQL_URL `
  --apply-migrations `
  --verify `
  --report-out migration_artifacts\migration_committed_report.json

# 4. Run standalone deep validation independently
.\migration_tool\target\debug\sqlite_to_mysql_migrator.exe validate `
  --snapshot $snap `
  --database-url $env:TARGET_MYSQL_URL `
  --report-out migration_artifacts\validation_report.json
```

**Important Cutover Secret Reminder:** Copy `.server_secret.snapshot` (or `%APPDATA%\com.drawing.app\.server_secret`) into the target MySQL deployment's `--data-dir` (or `%APPDATA%\com.drawing.app\.server_secret` if preserved) so HMAC tokens behave consistently cleanly. (Re-login cleanly establishes new MySQL `user_sessions` rows even if old ephemeral tokens were cleared.)
