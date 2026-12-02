use argon2::{
    password_hash::{rand_core::OsRng as ArgonOsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use rusqlite::{params, backup::Backup, Connection};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use uuid::Uuid;
use chrono::Utc;
use rand::rngs::OsRng;
use rand::Rng;
use sha2::{Digest, Sha256};

pub type DbResult<T> = std::result::Result<T, String>;

pub const LATEST_SCHEMA_VERSION: i64 = 3;

pub const VALID_ROLES: &[&str] = &[
    "crm_operator",
    "calling_officer",
    "receipt_officer",
    "overview_viewer",
    "SUPER_ADMIN",
];

pub fn is_valid_role(role: &str) -> bool {
    VALID_ROLES.contains(&role)
}

#[derive(Debug, Clone, Default)]
pub struct ActorContext {
    pub username: Option<String>,
    pub role: Option<String>,
    pub client_ip: Option<String>,
}

pub fn hash_password(password: &str, salt: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(salt.as_bytes());
    hasher.update(password.as_bytes());
    hasher.update(salt.as_bytes());
    format!("{:x}", hasher.finalize())
}

pub fn hash_password_argon2id(password: &str) -> DbResult<String> {
    let salt = SaltString::generate(&mut ArgonOsRng);
    let argon2 = Argon2::default();
    argon2
        .hash_password(password.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| format!("Failed to hash password: {}", e))
}

pub fn verify_password_any(password: &str, stored_hash: &str, legacy_salt: &str) -> (bool, bool) {
    if stored_hash.starts_with("$argon2") {
        if let Ok(parsed) = PasswordHash::new(stored_hash) {
            let ok = Argon2::default()
                .verify_password(password.as_bytes(), &parsed)
                .is_ok();
            return (ok, false);
        }
        return (false, false);
    }

    let computed = hash_password(password, legacy_salt);
    let a = computed.as_bytes();
    let b = stored_hash.as_bytes();
    if a.len() != b.len() {
        return (false, false);
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    let ok = diff == 0;
    (ok, ok) // valid legacy SHA-256 hash should upgrade to Argon2id transparently
}

pub struct Database {
    pub conn: Mutex<Connection>,
    pub db_path: Option<PathBuf>,
    pub backup_dir: Option<PathBuf>,
}

fn default_password_status() -> String {
    "set".to_string()
}

fn default_token_version() -> i64 {
    1
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct UserRecord {
    pub id: String,
    pub username: String,
    #[serde(skip_serializing)]
    pub password_hash: String,
    #[serde(skip_serializing)]
    pub salt: String,
    pub full_name: String,
    pub role: String, // "crm_operator", "calling_officer", "receipt_officer", "overview_viewer", "SUPER_ADMIN"
    pub is_active: bool,
    #[serde(default)]
    pub must_change_password: bool,
    #[serde(default = "default_password_status")]
    pub password_status: String,
    #[serde(default)]
    pub password_changed_at: Option<String>,
    #[serde(default = "default_token_version")]
    pub token_version: i64,
    pub created_at: String,
    pub updated_at: String,
    pub last_login_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct UserInput {
    pub username: String,
    pub password: Option<String>,
    pub full_name: String,
    pub role: String,
    pub is_active: Option<bool>,
    #[serde(default)]
    pub must_change_password: Option<bool>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PrizeReceiptRecord {
    pub id: String,
    pub receipt_number: String,
    pub draw_id: String,
    pub event_name: String,
    pub participant_name: String,
    pub bib_number: String,
    pub prize_name: String,
    pub prize_category: String,
    #[serde(default)]
    pub recipient_id_card: Option<String>,
    pub handover_date: String,
    pub recipient_signature: Option<String>,
    pub authorized_staff: String,
    pub authorized_staff_signature: Option<String>,
    pub status: String,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PrizeReceiptInput {
    pub draw_id: String,
    pub event_name: Option<String>,
    pub participant_name: Option<String>,
    pub bib_number: Option<String>,
    pub prize_name: Option<String>,
    pub prize_category: Option<String>,
    #[serde(default)]
    pub recipient_id_card: Option<String>,
    pub handover_date: Option<String>,
    pub recipient_signature: Option<String>,
    pub authorized_staff: String,
    pub authorized_staff_signature: Option<String>,
    pub status: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ParticipantRecord {
    pub id: String,
    pub bib_number: String,
    pub full_name: String,
    pub category: String,
    pub eligibility_status: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ParticipantInput {
    pub bib_number: String,
    pub full_name: String,
    pub category: String,
    pub eligibility_status: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ImportResult {
    pub imported_count: usize,
    pub updated_count: usize,
    pub skipped_count: usize,
    pub error_count: usize,
    pub errors: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ParticipantStats {
    pub total: usize,
    pub eligible: usize,
    pub ineligible: usize,
    pub disqualified: usize,
    pub winners_count: usize,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PrizeRecord {
    pub id: String,
    pub name: String,
    pub description: String,
    pub image_path: Option<String>,
    #[serde(default)]
    pub image_settings_json: Option<String>,
    pub prize_tier: String,
    pub quantity: i64,
    pub remaining_quantity: i64,
    pub display_order: i64,
    pub animation_style: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    pub created_at: String,
    #[serde(default)]
    pub updated_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PrizeInput {
    pub name: String,
    pub description: String,
    pub image_path: Option<String>,
    #[serde(default)]
    pub image_settings_json: Option<String>,
    #[serde(default)]
    pub image_settings: Option<serde_json::Value>,
    pub prize_tier: String,
    pub quantity: i64,
    pub display_order: Option<i64>,
    pub animation_style: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DrawRecordData {
    pub id: String,
    pub prize_id: String,
    pub prize_name: String,
    pub prize_tier: String,
    pub participant_id: String,
    pub bib_number_snapshot: String,
    pub participant_name_snapshot: String,
    pub category_snapshot: String,
    pub candidate_pool_size: i64,
    pub draw_status: String,
    pub invalidation_reason: Option<String>,
    #[serde(default = "default_call_status")]
    pub call_status: String,
    pub call_notes: Option<String>,
    pub skip_reason: Option<String>,
    pub called_at: Option<String>,
    #[serde(default = "default_receipt_status")]
    pub receipt_status: String,
    pub receipt_id: Option<String>,
    pub draw_batch_id: Option<String>,
    pub batch_index: Option<i64>,
    pub batch_total: Option<i64>,
    pub drawn_at: String,
    pub confirmed_at: Option<String>,
}

fn default_call_status() -> String {
    "pending_call".to_string()
}

fn default_receipt_status() -> String {
    "pending".to_string()
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DrawSettingsRecord {
    pub id: String,
    pub event_name: String,
    pub event_subtitle: String,
    pub event_logo_url: Option<String>,
    pub allow_multiple_wins: bool,
    pub animation_duration_seconds: f64,
    pub countdown_seconds: i64,
    pub accent_color: String,
    pub sound_enabled: bool,
    pub bgm_volume: f64,
    pub sfx_volume: f64,
    #[serde(default)]
    pub animation_config_json: Option<String>,
}

fn default_audit_result() -> String {
    "success".to_string()
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AuditLogRecord {
    pub id: String,
    pub action: String,
    pub entity_type: String,
    pub entity_id: Option<String>,
    pub details: String,
    #[serde(default)]
    pub actor_username: Option<String>,
    #[serde(default)]
    pub actor_role: Option<String>,
    #[serde(default)]
    pub client_ip: Option<String>,
    #[serde(default)]
    pub previous_value: Option<String>,
    #[serde(default)]
    pub new_value: Option<String>,
    #[serde(default = "default_audit_result")]
    pub result: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BackupRecord {
    pub id: String,
    pub file_name: String,
    pub file_path: String,
    pub size_bytes: i64,
    pub trigger_type: String,
    pub integrity_status: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct IntegrityReport {
    pub ok: bool,
    pub integrity_check: String,
    pub foreign_key_violations: usize,
    pub schema_version: i64,
    pub participants_count: i64,
    pub prizes_count: i64,
    pub draws_count: i64,
    pub receipts_count: i64,
    pub users_count: i64,
    pub audit_logs_count: i64,
    pub checked_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct StageStateRecord {
    pub payload_json: String,
    pub revision: i64,
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct StagePublicData {
    pub confirmed_winners: Vec<DrawRecordData>,
    pub eligible_pool_count: usize,
    pub sample_bibs: Vec<String>,
}

impl Database {
    pub fn new(db_path: PathBuf) -> DbResult<Self> {
        let backup_dir = db_path
            .parent()
            .map(|p| p.join("backups"))
            .unwrap_or_else(|| PathBuf::from("backups"));
        Self::new_with_backup_dir(db_path, backup_dir)
    }

    pub fn new_with_backup_dir(db_path: PathBuf, backup_dir: PathBuf) -> DbResult<Self> {
        let resolved_db_path = if db_path.is_absolute() {
            db_path.clone()
        } else if let Ok(cwd) = std::env::current_dir() {
            cwd.join(&db_path)
        } else {
            db_path.clone()
        };

        if let Some(parent) = resolved_db_path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent).map_err(|e| {
                    format!(
                        "Failed to create database folder '{}': {}",
                        parent.display(),
                        e
                    )
                })?;
            }
        }
        if !backup_dir.as_os_str().is_empty() {
            std::fs::create_dir_all(&backup_dir).map_err(|e| {
                format!(
                    "Failed to create backup folder '{}': {}",
                    backup_dir.display(),
                    e
                )
            })?;
        }

        let db_already_existed = resolved_db_path.exists()
            && std::fs::metadata(&resolved_db_path)
                .map(|m| m.len() > 0)
                .unwrap_or(false);

        let conn = Connection::open(&resolved_db_path).map_err(|e| {
            format!(
                "{} (resolved path: '{}')",
                e,
                resolved_db_path.display()
            )
        })?;
        let db = Database {
            conn: Mutex::new(conn),
            db_path: Some(resolved_db_path),
            backup_dir: Some(backup_dir),
        };

        if db_already_existed {
            let needs_migration = db.current_schema_version() < LATEST_SCHEMA_VERSION;
            if needs_migration {
                let _ = db.create_backup("pre_migration");
            }
        }

        db.run_migrations()?;
        db.seed_initial_dummy_participants_if_empty(1000)?;
        db.sync_categories_from_participants()?;
        Ok(db)
    }

    pub fn new_in_memory() -> DbResult<Self> {
        let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
        let db = Database {
            conn: Mutex::new(conn),
            db_path: None,
            backup_dir: None,
        };
        db.run_migrations()?;
        Ok(db)
    }

    pub(crate) fn ensure_category_row_conn(conn: &Connection, raw_name: &str) {
        let clean = raw_name.trim();
        if clean.is_empty() {
            return;
        }
        let exists: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM categories WHERE name = ?1 COLLATE NOCASE",
                params![clean],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if exists == 0 {
            let max_order: i64 = conn
                .query_row(
                    "SELECT COALESCE(MAX(display_order), -1) + 1 FROM categories",
                    [],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            let now = Utc::now().to_rfc3339();
            let id = Uuid::new_v4().to_string();
            let _ = conn.execute(
                "INSERT OR IGNORE INTO categories (id, name, description, is_active, display_order, created_at, updated_at)
                 VALUES (?1, ?2, '', 1, ?3, ?4, ?4)",
                params![&id, clean, max_order, &now],
            );
        }
    }

    pub fn sync_categories_from_participants(&self) -> DbResult<()> {
        let conn = self.conn.lock().unwrap();
        let existing_cat_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM categories", [], |r| r.get(0))
            .unwrap_or(0);
        if existing_cat_count == 0 {
            let mut stmt = conn
                .prepare("SELECT DISTINCT TRIM(category) FROM participants WHERE TRIM(category) != '' ORDER BY TRIM(category) ASC")
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| r.get::<_, String>(0))
                .map_err(|e| e.to_string())?;
            let mut names = Vec::new();
            for row in rows {
                if let Ok(name) = row {
                    names.push(name);
                }
            }
            let now = Utc::now().to_rfc3339();
            for (idx, name) in names.into_iter().enumerate() {
                let id = Uuid::new_v4().to_string();
                let _ = conn.execute(
                    "INSERT OR IGNORE INTO categories (id, name, description, is_active, display_order, created_at, updated_at)
                     VALUES (?1, ?2, '', 1, ?3, ?4, ?4)",
                    params![&id, &name, idx as i64, &now],
                );
            }
        }
        Ok(())
    }

    fn current_schema_version(&self) -> i64 {
        let conn = self.conn.lock().unwrap();
        let has_table: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='schema_migrations'",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if has_table == 0 {
            return 0;
        }
        conn.query_row(
            "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0)
    }

    pub fn run_migrations(&self) -> DbResult<()> {
        let conn = self.conn.lock().unwrap();

        conn.execute_batch("
            PRAGMA foreign_keys = ON;
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = FULL;
            PRAGMA busy_timeout = 10000;
        ").map_err(|e| e.to_string())?;

        conn.execute_batch("
            CREATE TABLE IF NOT EXISTS participants (
                id TEXT PRIMARY KEY,
                bib_number TEXT NOT NULL UNIQUE COLLATE NOCASE,
                full_name TEXT NOT NULL,
                category TEXT NOT NULL,
                eligibility_status TEXT NOT NULL DEFAULT 'eligible',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_participants_bib ON participants (bib_number);
            CREATE INDEX IF NOT EXISTS idx_participants_category ON participants (category);
            CREATE INDEX IF NOT EXISTS idx_participants_eligibility ON participants (eligibility_status);

            CREATE TABLE IF NOT EXISTS prizes (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                image_path TEXT,
                image_settings_json TEXT,
                prize_tier TEXT NOT NULL DEFAULT 'lucky',
                quantity INTEGER NOT NULL DEFAULT 1,
                remaining_quantity INTEGER NOT NULL DEFAULT 1,
                display_order INTEGER NOT NULL DEFAULT 0,
                animation_style TEXT,
                created_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_prizes_order ON prizes (display_order);

            CREATE TABLE IF NOT EXISTS draws (
                id TEXT PRIMARY KEY,
                prize_id TEXT NOT NULL,
                participant_id TEXT NOT NULL,
                bib_number_snapshot TEXT NOT NULL,
                participant_name_snapshot TEXT NOT NULL,
                category_snapshot TEXT NOT NULL,
                candidate_pool_size INTEGER NOT NULL,
                draw_status TEXT NOT NULL DEFAULT 'pending_confirmation',
                invalidation_reason TEXT,
                drawn_at TEXT NOT NULL,
                confirmed_at TEXT,
                FOREIGN KEY (prize_id) REFERENCES prizes(id) ON DELETE CASCADE,
                FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE RESTRICT
            );

            CREATE INDEX IF NOT EXISTS idx_draws_prize ON draws (prize_id);
            CREATE INDEX IF NOT EXISTS idx_draws_participant ON draws (participant_id);
            CREATE INDEX IF NOT EXISTS idx_draws_status ON draws (draw_status);

            CREATE TABLE IF NOT EXISTS draw_settings (
                id TEXT PRIMARY KEY,
                event_name TEXT NOT NULL DEFAULT 'GRAND BIB DRAW',
                event_subtitle TEXT NOT NULL DEFAULT 'ANNUAL INTERNATIONAL MARATHON CHAMPIONSHIP',
                event_logo_url TEXT,
                allow_multiple_wins INTEGER NOT NULL DEFAULT 0,
                animation_duration_seconds REAL NOT NULL DEFAULT 10.0,
                countdown_seconds INTEGER NOT NULL DEFAULT 3,
                accent_color TEXT NOT NULL DEFAULT '#f5b942',
                sound_enabled INTEGER NOT NULL DEFAULT 0,
                bgm_volume REAL NOT NULL DEFAULT 0.65,
                sfx_volume REAL NOT NULL DEFAULT 0.85,
                animation_config_json TEXT
            );

            CREATE TABLE IF NOT EXISTS audit_logs (
                id TEXT PRIMARY KEY,
                action TEXT NOT NULL,
                entity_type TEXT NOT NULL,
                entity_id TEXT,
                details TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs (created_at);

            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                salt TEXT NOT NULL,
                full_name TEXT NOT NULL,
                role TEXT NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                last_login_at TEXT
            );

            CREATE INDEX IF NOT EXISTS idx_users_username ON users (username);
            CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);

            CREATE TABLE IF NOT EXISTS prize_receipts (
                id TEXT PRIMARY KEY,
                receipt_number TEXT NOT NULL UNIQUE,
                draw_id TEXT NOT NULL UNIQUE,
                event_name TEXT NOT NULL,
                participant_name TEXT NOT NULL,
                bib_number TEXT NOT NULL,
                prize_name TEXT NOT NULL,
                prize_category TEXT NOT NULL,
                handover_date TEXT NOT NULL,
                recipient_signature TEXT,
                authorized_staff TEXT NOT NULL,
                authorized_staff_signature TEXT,
                status TEXT NOT NULL DEFAULT 'issued',
                notes TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (draw_id) REFERENCES draws(id) ON DELETE RESTRICT
            );

            CREATE INDEX IF NOT EXISTS idx_receipts_draw ON prize_receipts (draw_id);
            CREATE INDEX IF NOT EXISTS idx_receipts_bib ON prize_receipts (bib_number);

            CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS idempotency_keys (
                key TEXT PRIMARY KEY,
                method TEXT NOT NULL,
                path TEXT NOT NULL,
                actor TEXT,
                status_code INTEGER NOT NULL,
                response_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS stage_state (
                id TEXT PRIMARY KEY,
                payload_json TEXT NOT NULL,
                revision INTEGER NOT NULL DEFAULT 1,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS backup_history (
                id TEXT PRIMARY KEY,
                file_name TEXT NOT NULL,
                file_path TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                trigger_type TEXT NOT NULL,
                integrity_status TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS categories (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                description TEXT NOT NULL DEFAULT '',
                is_active INTEGER NOT NULL DEFAULT 1,
                display_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_categories_order ON categories (display_order, name);

            CREATE TABLE IF NOT EXISTS user_sessions (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                username TEXT NOT NULL,
                role TEXT NOT NULL,
                ip TEXT NOT NULL,
                device_name TEXT,
                issued_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                last_seen_at TEXT NOT NULL,
                revoked_at TEXT,
                revoked_by TEXT,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions (user_id);
            CREATE INDEX IF NOT EXISTS idx_sessions_active ON user_sessions (revoked_at, expires_at);
        ").map_err(|e| e.to_string())?;

        // Idempotent migrations for existing databases (v2)
        let _ = conn.execute("ALTER TABLE draw_settings ADD COLUMN animation_config_json TEXT", []);
        let _ = conn.execute("ALTER TABLE prizes ADD COLUMN status TEXT NOT NULL DEFAULT 'active'", []);
        let _ = conn.execute("ALTER TABLE prizes ADD COLUMN updated_at TEXT", []);
        let _ = conn.execute("ALTER TABLE prizes ADD COLUMN image_settings_json TEXT", []);
        let _ = conn.execute("ALTER TABLE prizes ADD COLUMN version INTEGER NOT NULL DEFAULT 1", []);
        let _ = conn.execute("ALTER TABLE prizes ADD COLUMN updated_by TEXT", []);
        let _ = conn.execute("ALTER TABLE draws ADD COLUMN call_status TEXT NOT NULL DEFAULT 'pending_call'", []);
        let _ = conn.execute("ALTER TABLE draws ADD COLUMN call_notes TEXT", []);
        let _ = conn.execute("ALTER TABLE draws ADD COLUMN skip_reason TEXT", []);
        let _ = conn.execute("ALTER TABLE draws ADD COLUMN called_at TEXT", []);
        let _ = conn.execute("ALTER TABLE draws ADD COLUMN receipt_status TEXT NOT NULL DEFAULT 'pending'", []);
        let _ = conn.execute("ALTER TABLE draws ADD COLUMN receipt_id TEXT", []);
        let _ = conn.execute("ALTER TABLE draws ADD COLUMN draw_batch_id TEXT", []);
        let _ = conn.execute("ALTER TABLE draws ADD COLUMN batch_index INTEGER", []);
        let _ = conn.execute("ALTER TABLE draws ADD COLUMN batch_total INTEGER", []);
        let _ = conn.execute("ALTER TABLE draws ADD COLUMN version INTEGER NOT NULL DEFAULT 1", []);
        let _ = conn.execute("ALTER TABLE draws ADD COLUMN updated_by TEXT", []);
        let _ = conn.execute("ALTER TABLE draws ADD COLUMN updated_at TEXT", []);
        let _ = conn.execute("ALTER TABLE audit_logs ADD COLUMN actor_username TEXT", []);
        let _ = conn.execute("ALTER TABLE audit_logs ADD COLUMN actor_role TEXT", []);
        let _ = conn.execute("ALTER TABLE audit_logs ADD COLUMN client_ip TEXT", []);
        let _ = conn.execute("ALTER TABLE prize_receipts ADD COLUMN recipient_id_card TEXT", []);
        let _ = conn.execute("ALTER TABLE prize_receipts ADD COLUMN version INTEGER NOT NULL DEFAULT 1", []);
        let _ = conn.execute("ALTER TABLE prize_receipts ADD COLUMN updated_by TEXT", []);

        // Idempotent migrations for Super Admin RBAC, password hygiene, category registry & draw snapshots (v3)
        let _ = conn.execute("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1", []);
        let _ = conn.execute("ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0", []);
        let _ = conn.execute("ALTER TABLE users ADD COLUMN password_status TEXT NOT NULL DEFAULT 'set'", []);
        let _ = conn.execute("ALTER TABLE users ADD COLUMN password_changed_at TEXT", []);
        let _ = conn.execute("ALTER TABLE users ADD COLUMN created_by TEXT", []);
        let _ = conn.execute("ALTER TABLE draws ADD COLUMN prize_name_snapshot TEXT", []);
        let _ = conn.execute("ALTER TABLE draws ADD COLUMN prize_tier_snapshot TEXT", []);
        let _ = conn.execute("ALTER TABLE audit_logs ADD COLUMN previous_value TEXT", []);
        let _ = conn.execute("ALTER TABLE audit_logs ADD COLUMN new_value TEXT", []);
        let _ = conn.execute("ALTER TABLE audit_logs ADD COLUMN result TEXT NOT NULL DEFAULT 'success'", []);

        // Backfill historical prize snapshots on draws so editing prizes never alters historical winners
        let _ = conn.execute(
            "UPDATE draws
             SET prize_name_snapshot = (SELECT name FROM prizes WHERE prizes.id = draws.prize_id),
                 prize_tier_snapshot = (SELECT prize_tier FROM prizes WHERE prizes.id = draws.prize_id)
             WHERE prize_name_snapshot IS NULL OR prize_tier_snapshot IS NULL",
            [],
        );

        let now_mig = Utc::now().to_rfc3339();
        let _ = conn.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (1, 'baseline_v1', ?1)",
            params![&now_mig],
        );
        let _ = conn.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (2, 'centralized_sync_and_reliability_v2', ?1)",
            params![&now_mig],
        );
        let _ = conn.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (3, 'super_admin_rbac_categories_sessions_v3', ?1)",
            params![&now_mig],
        );

        let mut check_stmt = conn.prepare("SELECT COUNT(*) FROM draw_settings WHERE id = 'default'").map_err(|e| e.to_string())?;
        let count: i64 = check_stmt.query_row([], |row| row.get(0)).unwrap_or(0);
        if count == 0 {
            let _ = conn.execute(
                "INSERT INTO draw_settings (id, event_name, event_subtitle) VALUES ('default', 'GRAND BIB DRAW', 'ANNUAL INTERNATIONAL MARATHON CHAMPIONSHIP')",
                [],
            );
        }

        let mut check_users = conn.prepare("SELECT COUNT(*) FROM users").map_err(|e| e.to_string())?;
        let user_count: i64 = check_users.query_row([], |row| row.get(0)).unwrap_or(0);
        let default_users = [
            ("operator", "Operator2026!", "CRM Operations Director", "crm_operator"),
            ("caller", "Caller2026!", "Lead Calling Officer", "calling_officer"),
            ("receipt", "Receipt2026!", "Prize Handover Officer", "receipt_officer"),
            ("overview", "Overview2026!", "Hasil Undian Display Board", "overview_viewer"),
        ];
        if user_count == 0 {
            let now = Utc::now().to_rfc3339();
            for (username, pass, full_name, role) in default_users {
                let id = Uuid::new_v4().to_string();
                let hash = hash_password_argon2id(pass)?;
                let _ = conn.execute(
                    "INSERT INTO users (id, username, password_hash, salt, full_name, role, is_active, token_version, must_change_password, password_status, password_changed_at, created_at, updated_at)
                     VALUES (?1, ?2, ?3, 'argon2id', ?4, ?5, 1, 1, 0, 'set', ?6, ?6, ?6)",
                    params![&id, username, &hash, full_name, role, &now],
                );
            }
        } else {
            // Upgrade path for existing databases: ensure the dedicated 'overview' board account exists
            let overview_exists: i64 = conn
                .query_row("SELECT COUNT(*) FROM users WHERE username = 'overview'", [], |row| row.get(0))
                .unwrap_or(0);
            if overview_exists == 0 {
                let now = Utc::now().to_rfc3339();
                let (username, pass, full_name, role) = default_users[3];
                let id = Uuid::new_v4().to_string();
                let hash = hash_password_argon2id(pass)?;
                let _ = conn.execute(
                    "INSERT INTO users (id, username, password_hash, salt, full_name, role, is_active, token_version, must_change_password, password_status, password_changed_at, created_at, updated_at)
                     VALUES (?1, ?2, ?3, 'argon2id', ?4, ?5, 1, 1, 0, 'set', ?6, ?6, ?6)",
                    params![&id, username, &hash, full_name, role, &now],
                );
            }
        }

        let mut check_prize = conn.prepare("SELECT COUNT(*) FROM prizes").map_err(|e| e.to_string())?;
        let prize_count: i64 = check_prize.query_row([], |row| row.get(0)).unwrap_or(0);
        if prize_count == 0 {
            let now = Utc::now().to_rfc3339();
            let default_prizes = vec![
                ("Lucky Runner Hydro Pack", "High-performance hydration vest with soft flasks", "lucky", 5, 0),
                ("GPS Sports Smartwatch", "Rugged titanium multisport GPS watch with sapphire crystal", "special", 3, 1),
                ("Carbon Racing SuperShoes", "Elite championship carbon-plated marathon race footwear", "main", 2, 2),
                ("World Major Marathon Tour & Trophy", "All-inclusive VIP race entry, luxury flights & grand winner trophy", "grand", 1, 3),
            ];

            for (name, desc, tier, qty, order) in default_prizes {
                let id = Uuid::new_v4().to_string();
                let _ = conn.execute(
                    "INSERT INTO prizes (id, name, description, prize_tier, quantity, remaining_quantity, display_order, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6, ?7)",
                    params![&id, name, desc, tier, qty, order, &now],
                );
            }
        }

        Ok(())
    }

    pub fn seed_initial_dummy_participants_if_empty(&self, count: usize) -> DbResult<()> {
        let conn = self.conn.lock().unwrap();

        let existing_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM participants", [], |row| row.get(0))
            .unwrap_or(0);
        if existing_count > 0 {
            return Ok(());
        }

        let already_seeded: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM audit_logs WHERE action = 'INITIAL_SEED_1000'",
                [],
                |row| row.get(0),
            )
            .unwrap_or(0);
        if already_seeded > 0 {
            return Ok(());
        }

        let first_names = [
            "Aditya", "Budi", "Citra", "Dewi", "Eko", "Fajar", "Gita", "Hendra",
            "Indah", "Joko", "Kartika", "Lukman", "Maya", "Nadia", "Oka", "Putri",
            "Rizky", "Sari", "Taufik", "Utami", "Vino", "Wulan", "Yusuf", "Zahra",
            "Kevin", "Clarissa", "Daniel", "Michelle", "Jonathan", "Stephanie", "Bagus", "Rina",
        ];
        let last_names = [
            "Pratama", "Santoso", "Wijaya", "Kusuma", "Saputra", "Hidayat", "Nugroho", "Putra",
            "Lestari", "Wibowo", "Setiawan", "Gunawan", "Permata", "Halim", "Tanoto", "Siregar",
            "Nasution", "Mahendra", "Suryadi", "Kurniawan", "Hartono", "Chandra", "Susanto", "wardhana",
        ];
        let categories = [
            "5K Fun Run",
            "10K Challenge",
            "21K Half Marathon",
            "42K Full Marathon",
        ];

        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let now = Utc::now().to_rfc3339();

        {
            let mut stmt = tx
                .prepare(
                    "INSERT INTO participants (id, bib_number, full_name, category, eligibility_status, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, 'eligible', ?5, ?5)",
                )
                .map_err(|e| e.to_string())?;

            for i in 1..=count {
                let id = Uuid::new_v4().to_string();
                let bib = format!("{:06}", i);
                let fn_idx = (i * 7 + 3) % first_names.len();
                let ln_idx = (i * 13 + 5) % last_names.len();
                let last_raw = last_names[ln_idx];
                let mut chars = last_raw.chars();
                let last_cap = match chars.next() {
                    None => String::new(),
                    Some(f) => f.to_uppercase().collect::<String>() + chars.as_str(),
                };
                let full_name = format!("{} {}", first_names[fn_idx], last_cap);
                let category = categories[(i - 1) % categories.len()];
                stmt.execute(params![&id, &bib, &full_name, category, &now])
                    .map_err(|e| e.to_string())?;
            }
        }

        let log_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, created_at)
             VALUES (?1, 'INITIAL_SEED_1000', 'participant', NULL, ?2, ?3)",
            params![
                &log_id,
                format!("Seeded {} dummy marathon participants (000001-{:06})", count, count),
                &now
            ],
        )
        .map_err(|e| e.to_string())?;

        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_participants(
        &self,
        search: Option<String>,
        category: Option<String>,
        eligibility: Option<String>,
        limit: Option<usize>,
        offset: Option<usize>,
    ) -> DbResult<Vec<ParticipantRecord>> {
        let conn = self.conn.lock().unwrap();

        let mut query = "SELECT id, bib_number, full_name, category, eligibility_status, created_at, updated_at FROM participants WHERE 1=1".to_string();
        let mut params_vec: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

        if let Some(ref s) = search {
            if !s.trim().is_empty() {
                query.push_str(" AND (bib_number LIKE ? OR full_name LIKE ?)");
                let pattern = format!("%{}%", s.trim());
                params_vec.push(Box::new(pattern.clone()));
                params_vec.push(Box::new(pattern));
            }
        }

        if let Some(ref cat) = category {
            if !cat.trim().is_empty() && cat != "all" {
                query.push_str(" AND category = ?");
                params_vec.push(Box::new(cat.clone()));
            }
        }

        if let Some(ref el) = eligibility {
            if !el.trim().is_empty() && el != "all" {
                query.push_str(" AND eligibility_status = ?");
                params_vec.push(Box::new(el.clone()));
            }
        }

        query.push_str(" ORDER BY bib_number ASC");

        if let Some(lim) = limit {
            query.push_str(&format!(" LIMIT {}", lim));
            if let Some(off) = offset {
                query.push_str(&format!(" OFFSET {}", off));
            }
        }

        let mut stmt = conn.prepare(&query).map_err(|e| e.to_string())?;
        let rusqlite_params: Vec<&dyn rusqlite::ToSql> = params_vec.iter().map(|b| b.as_ref()).collect();

        let rows = stmt.query_map(&rusqlite_params[..], |row| {
            Ok(ParticipantRecord {
                id: row.get(0)?,
                bib_number: row.get(1)?,
                full_name: row.get(2)?,
                category: row.get(3)?,
                eligibility_status: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
            })
        }).map_err(|e| e.to_string())?;

        let mut result = Vec::new();
        for r in rows {
            result.push(r.map_err(|e| e.to_string())?);
        }
        Ok(result)
    }

    pub fn get_participant_stats(&self) -> DbResult<ParticipantStats> {
        let conn = self.conn.lock().unwrap();
        
        let total: usize = conn.query_row("SELECT COUNT(*) FROM participants", [], |r| r.get(0)).unwrap_or(0);
        let eligible: usize = conn.query_row("SELECT COUNT(*) FROM participants WHERE eligibility_status = 'eligible'", [], |r| r.get(0)).unwrap_or(0);
        let ineligible: usize = conn.query_row("SELECT COUNT(*) FROM participants WHERE eligibility_status = 'ineligible'", [], |r| r.get(0)).unwrap_or(0);
        let disqualified: usize = conn.query_row("SELECT COUNT(*) FROM participants WHERE eligibility_status = 'disqualified'", [], |r| r.get(0)).unwrap_or(0);
        
        let winners_count: usize = conn.query_row(
            "SELECT COUNT(DISTINCT participant_id) FROM draws WHERE draw_status = 'confirmed'",
            [],
            |r| r.get(0),
        ).unwrap_or(0);

        Ok(ParticipantStats {
            total,
            eligible,
            ineligible,
            disqualified,
            winners_count,
        })
    }

    pub fn get_categories(&self) -> DbResult<Vec<String>> {
        let conn = self.conn.lock().unwrap();
        let cat_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM categories", [], |r| r.get(0))
            .unwrap_or(0);
        let mut cats = Vec::new();
        if cat_count > 0 {
            let mut stmt = conn
                .prepare("SELECT name FROM categories WHERE is_active = 1 ORDER BY display_order ASC, name ASC")
                .map_err(|e| e.to_string())?;
            let rows = stmt.query_map([], |row| row.get(0)).map_err(|e| e.to_string())?;
            for r in rows {
                cats.push(r.map_err(|e| e.to_string())?);
            }
        } else {
            let mut stmt = conn
                .prepare("SELECT DISTINCT category FROM participants ORDER BY category ASC")
                .map_err(|e| e.to_string())?;
            let rows = stmt.query_map([], |row| row.get(0)).map_err(|e| e.to_string())?;
            for r in rows {
                cats.push(r.map_err(|e| e.to_string())?);
            }
        }
        Ok(cats)
    }

    pub fn insert_participant(&self, input: ParticipantInput) -> DbResult<ParticipantRecord> {
        let conn = self.conn.lock().unwrap();
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        let status = input.eligibility_status.unwrap_or_else(|| "eligible".to_string());

        conn.execute(
            "INSERT INTO participants (id, bib_number, full_name, category, eligibility_status, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![&id, &input.bib_number, &input.full_name, &input.category, &status, &now, &now],
        ).map_err(|e| e.to_string())?;

        let log_id = Uuid::new_v4().to_string();
        let details = format!("Added participant Bib: {}, Name: {}", input.bib_number, input.full_name);
        let _ = conn.execute(
            "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![&log_id, "CREATE_PARTICIPANT", "participant", &id, &details, &now],
        );
        Self::ensure_category_row_conn(&conn, &input.category);

        Ok(ParticipantRecord {
            id,
            bib_number: input.bib_number,
            full_name: input.full_name,
            category: input.category,
            eligibility_status: status,
            created_at: now.clone(),
            updated_at: now,
        })
    }

    pub fn update_participant(&self, id: &str, input: ParticipantInput) -> DbResult<bool> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now().to_rfc3339();
        let status = input.eligibility_status.unwrap_or_else(|| "eligible".to_string());

        let affected = conn.execute(
            "UPDATE participants 
             SET bib_number = ?1, full_name = ?2, category = ?3, eligibility_status = ?4, updated_at = ?5
             WHERE id = ?6",
            params![&input.bib_number, &input.full_name, &input.category, &status, &now, id],
        ).map_err(|e| e.to_string())?;

        Ok(affected > 0)
    }



    pub fn set_participant_eligibility(&self, id: &str, status: &str) -> DbResult<bool> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now().to_rfc3339();
        let affected = conn.execute(
            "UPDATE participants SET eligibility_status = ?1, updated_at = ?2 WHERE id = ?3",
            params![status, &now, id],
        ).map_err(|e| e.to_string())?;
        Ok(affected > 0)
    }



    pub fn delete_participant(&self, id: &str) -> DbResult<bool> {
        let conn = self.conn.lock().unwrap();
        let affected = conn.execute("DELETE FROM participants WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
        Ok(affected > 0)
    }



    pub fn clear_all_participants(&self) -> DbResult<usize> {
        let conn = self.conn.lock().unwrap();
        let count = conn.execute("DELETE FROM participants", []).map_err(|e| e.to_string())?;
        let now = Utc::now().to_rfc3339();
        let log_id = Uuid::new_v4().to_string();
        let _ = conn.execute(
            "INSERT INTO audit_logs (id, action, entity_type, details, created_at) VALUES (?1, 'CLEAR_PARTICIPANTS', 'participants', 'Cleared all participant records', ?2)",
            params![&log_id, &now],
        );
        Ok(count)
    }

    pub fn batch_import_participants(
        &self,
        participants: Vec<ParticipantInput>,
        on_duplicate_update: bool,
    ) -> DbResult<ImportResult> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        let mut imported = 0;
        let mut updated = 0;
        let mut skipped = 0;
        let mut error_count = 0;
        let mut errors = Vec::new();

        let now = Utc::now().to_rfc3339();

        for (idx, p) in participants.into_iter().enumerate() {
            let bib = p.bib_number.trim();
            let name = p.full_name.trim();
            let cat = p.category.trim();
            let status = p.eligibility_status.unwrap_or_else(|| "eligible".to_string());

            if bib.is_empty() {
                error_count += 1;
                errors.push(format!("Row {}: Bib number is missing or empty", idx + 1));
                continue;
            }

            if name.is_empty() {
                error_count += 1;
                errors.push(format!("Row {} (Bib {}): Full name is required", idx + 1, bib));
                continue;
            }

            let cat = if cat.is_empty() { "General".to_string() } else { cat.to_string() };

            let existing_id: Result<String, _> = {
                let mut check_stmt = tx.prepare("SELECT id FROM participants WHERE bib_number = ?1").map_err(|e| e.to_string())?;
                check_stmt.query_row(params![bib], |row| row.get(0))
            };

            match existing_id {
                Ok(id) => {
                    if on_duplicate_update {
                        tx.execute(
                            "UPDATE participants SET full_name = ?1, category = ?2, eligibility_status = ?3, updated_at = ?4 WHERE id = ?5",
                            params![name, &cat, &status, &now, &id],
                        ).map_err(|e| e.to_string())?;
                        updated += 1;
                    } else {
                        skipped += 1;
                    }
                }
                Err(_) => {
                    let new_id = Uuid::new_v4().to_string();
                    tx.execute(
                        "INSERT INTO participants (id, bib_number, full_name, category, eligibility_status, created_at, updated_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                        params![&new_id, bib, name, &cat, &status, &now, &now],
                    ).map_err(|e| e.to_string())?;
                    imported += 1;
                }
            }
            Self::ensure_category_row_conn(&tx, &cat);
        }

        let log_id = Uuid::new_v4().to_string();
        let log_details = format!("Batch imported: {} added, {} updated, {} skipped, {} errors", imported, updated, skipped, error_count);
        let _ = tx.execute(
            "INSERT INTO audit_logs (id, action, entity_type, details, created_at) VALUES (?1, 'BATCH_IMPORT', 'participants', ?2, ?3)",
            params![&log_id, &log_details, &now],
        );

        tx.commit().map_err(|e| e.to_string())?;

        Ok(ImportResult {
            imported_count: imported,
            updated_count: updated,
            skipped_count: skipped,
            error_count,
            errors,
        })
    }

    pub fn get_prizes(&self) -> DbResult<Vec<PrizeRecord>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, name, description, image_path, prize_tier, quantity, remaining_quantity, display_order, animation_style, COALESCE(status, 'active'), created_at, updated_at, image_settings_json 
             FROM prizes ORDER BY display_order ASC, created_at ASC"
        ).map_err(|e| e.to_string())?;

        let rows = stmt.query_map([], |row| {
            Ok(PrizeRecord {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                image_path: row.get(3)?,
                prize_tier: row.get(4)?,
                quantity: row.get(5)?,
                remaining_quantity: row.get(6)?,
                display_order: row.get(7)?,
                animation_style: row.get(8)?,
                status: row.get(9)?,
                created_at: row.get(10)?,
                updated_at: row.get(11)?,
                image_settings_json: row.get(12).ok(),
            })
        }).map_err(|e| e.to_string())?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| e.to_string())?);
        }
        Ok(list)
    }

    pub fn insert_prize(&self, input: PrizeInput) -> DbResult<PrizeRecord> {
        let conn = self.conn.lock().unwrap();
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        let status = match input.status.as_deref() {
            Some("archived") => "archived".to_string(),
            Some("disabled") | Some("inactive") => "disabled".to_string(),
            _ => "active".to_string(),
        };

        let order = match input.display_order {
            Some(o) => o,
            None => {
                let max_order: i64 = conn.query_row(
                    "SELECT COALESCE(MAX(display_order), -1) + 1 FROM prizes",
                    [],
                    |r| r.get(0),
                ).unwrap_or(0);
                max_order
            }
        };

        let img_settings_json = input.image_settings_json.or_else(|| input.image_settings.map(|v| v.to_string()));

        conn.execute(
            "INSERT INTO prizes (id, name, description, image_path, image_settings_json, prize_tier, quantity, remaining_quantity, display_order, animation_style, status, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, ?8, ?9, ?10, ?11, ?11)",
            params![&id, &input.name, &input.description, &input.image_path, &img_settings_json, &input.prize_tier, input.quantity, order, &input.animation_style, &status, &now],
        ).map_err(|e| e.to_string())?;

        let log_id = Uuid::new_v4().to_string();
        let details = format!("Created prize: {} (Tier: {}, Qty: {})", input.name, input.prize_tier, input.quantity);
        let _ = conn.execute(
            "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, created_at) VALUES (?1, 'CREATE_PRIZE', 'prize', ?2, ?3, ?4)",
            params![&log_id, &id, &details, &now],
        );

        Ok(PrizeRecord {
            id,
            name: input.name,
            description: input.description,
            image_path: input.image_path,
            image_settings_json: img_settings_json,
            prize_tier: input.prize_tier,
            quantity: input.quantity,
            remaining_quantity: input.quantity,
            display_order: order,
            animation_style: input.animation_style,
            status: Some(status),
            created_at: now.clone(),
            updated_at: Some(now),
        })
    }

    pub fn update_prize(&self, id: &str, input: PrizeInput) -> DbResult<bool> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now().to_rfc3339();
        let confirmed_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM draws WHERE prize_id = ?1 AND draw_status = 'confirmed'",
            params![id],
            |r| r.get(0),
        ).unwrap_or(0);

        if input.quantity < confirmed_count {
            return Err(format!(
                "Cannot reduce prize quantity ({}) below already-confirmed winner count ({})",
                input.quantity, confirmed_count
            ));
        }

        let new_remaining = std::cmp::max(0, input.quantity - confirmed_count);
        let existing_status: String = conn.query_row(
            "SELECT COALESCE(status, 'active') FROM prizes WHERE id = ?1",
            params![id],
            |r| r.get(0),
        ).unwrap_or_else(|_| "active".to_string());
        let next_status = match input.status.as_deref() {
            Some("archived") => "archived".to_string(),
            Some("disabled") | Some("inactive") => "disabled".to_string(),
            Some("active") => "active".to_string(),
            _ => existing_status,
        };

        let img_settings_json = input.image_settings_json.or_else(|| input.image_settings.map(|v| v.to_string()));

        let affected = if let Some(order) = input.display_order {
            conn.execute(
                "UPDATE prizes 
                 SET name = ?1, description = ?2, image_path = ?3, image_settings_json = ?4, prize_tier = ?5, quantity = ?6, remaining_quantity = ?7, display_order = ?8, animation_style = ?9, status = ?10, updated_at = ?11
                 WHERE id = ?12",
                params![&input.name, &input.description, &input.image_path, &img_settings_json, &input.prize_tier, input.quantity, new_remaining, order, &input.animation_style, &next_status, &now, id],
            ).map_err(|e| e.to_string())?
        } else {
            conn.execute(
                "UPDATE prizes 
                 SET name = ?1, description = ?2, image_path = ?3, image_settings_json = ?4, prize_tier = ?5, quantity = ?6, remaining_quantity = ?7, animation_style = ?8, status = ?9, updated_at = ?10
                 WHERE id = ?11",
                params![&input.name, &input.description, &input.image_path, &img_settings_json, &input.prize_tier, input.quantity, new_remaining, &input.animation_style, &next_status, &now, id],
            ).map_err(|e| e.to_string())?
        };
        Ok(affected > 0)
    }



    pub fn delete_prize(&self, id: &str) -> DbResult<bool> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now().to_rfc3339();

        // Guard against deleting a prize with an active pending_confirmation draw
        let pending_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM draws WHERE prize_id = ?1 AND draw_status = 'pending_confirmation'",
            params![id],
            |r| r.get(0),
        ).unwrap_or(0);
        if pending_count > 0 {
            return Err("Cannot delete or archive this prize while an active draw is pending confirmation. Complete or invalidate the active draw first.".to_string());
        }

        // Check if historical draw records exist for this prize
        let total_draws: i64 = conn.query_row(
            "SELECT COUNT(*) FROM draws WHERE prize_id = ?1",
            params![id],
            |r| r.get(0),
        ).unwrap_or(0);

        if total_draws > 0 {
            // Soft-delete / archive so historical draws and winner records remain 100% preserved
            let affected = conn.execute(
                "UPDATE prizes SET status = 'archived', updated_at = ?1 WHERE id = ?2",
                params![&now, id],
            ).map_err(|e| e.to_string())?;
            let log_id = Uuid::new_v4().to_string();
            let details = format!("Archived prize {} (preserved {} historical draw records)", id, total_draws);
            let _ = conn.execute(
                "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, created_at) VALUES (?1, 'ARCHIVE_PRIZE', 'prize', ?2, ?3, ?4)",
                params![&log_id, id, &details, &now],
            );
            return Ok(affected > 0);
        }

        let affected = conn.execute("DELETE FROM prizes WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
        if affected > 0 {
            let log_id = Uuid::new_v4().to_string();
            let details = format!("Permanently deleted unused prize {}", id);
            let _ = conn.execute(
                "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, created_at) VALUES (?1, 'DELETE_PRIZE', 'prize', ?2, ?3, ?4)",
                params![&log_id, id, &details, &now],
            );
        }
        Ok(affected > 0)
    }



    pub fn execute_multi_draw(&self, prize_id: &str, quantity: usize) -> DbResult<Vec<DrawRecordData>> {
        if quantity == 0 {
            return Err("Draw quantity must be at least 1".to_string());
        }

        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        let (prize_name, prize_tier, remaining_qty): (String, String, i64) = tx.query_row(
            "SELECT name, prize_tier, remaining_quantity FROM prizes WHERE id = ?1",
            params![prize_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        ).map_err(|e| e.to_string())?;

        if remaining_qty < (quantity as i64) {
            return Err(format!(
                "Prize has only {} remaining stock, cannot draw {} winners",
                remaining_qty, quantity
            ));
        }

        let allow_multiple_wins: bool = tx.query_row(
            "SELECT allow_multiple_wins FROM draw_settings WHERE id = 'default'",
            [],
            |r| {
                let v: i64 = r.get(0)?;
                Ok(v != 0)
            },
        ).unwrap_or(false);

        let mut candidate_query = "SELECT id, bib_number, full_name, category FROM participants WHERE eligibility_status = 'eligible'".to_string();
        if !allow_multiple_wins {
            candidate_query.push_str(" AND id NOT IN (SELECT participant_id FROM draws WHERE draw_status = 'confirmed' AND (call_status IS NULL OR call_status != 'skipped'))");
        }
        candidate_query.push_str(" ORDER BY bib_number ASC");

        let mut eligible_pool = Vec::new();
        {
            let mut stmt = tx.prepare(&candidate_query).map_err(|e| e.to_string())?;
            let candidates_iter = stmt.query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                ))
            }).map_err(|e| e.to_string())?;

            for c in candidates_iter {
                eligible_pool.push(c.map_err(|e| e.to_string())?);
            }
        }

        let pool_size = eligible_pool.len();
        if pool_size < quantity {
            return Err(format!(
                "Insufficient eligible candidates: {} available, {} requested",
                pool_size, quantity
            ));
        }

        let mut rng = OsRng;
        let mut chosen_indices: Vec<usize> = Vec::with_capacity(quantity);
        let mut available_indices: Vec<usize> = (0..pool_size).collect();

        for _ in 0..quantity {
            let pick_idx = rng.gen_range(0..available_indices.len());
            let chosen_item = available_indices.swap_remove(pick_idx);
            chosen_indices.push(chosen_item);
        }

        let batch_id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        let mut results = Vec::with_capacity(quantity);

        for (idx, &pool_idx) in chosen_indices.iter().enumerate() {
            let (selected_id, selected_bib, selected_name, selected_cat) = &eligible_pool[pool_idx];
            let draw_id = Uuid::new_v4().to_string();
            let b_idx = (idx + 1) as i64;
            let b_tot = quantity as i64;

            tx.execute(
                "INSERT INTO draws (id, prize_id, prize_name_snapshot, prize_tier_snapshot, participant_id, bib_number_snapshot, participant_name_snapshot, category_snapshot, candidate_pool_size, draw_status, call_status, receipt_status, draw_batch_id, batch_index, batch_total, drawn_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'pending_confirmation', 'pending_call', 'pending', ?10, ?11, ?12, ?13)",
                params![
                    &draw_id,
                    prize_id,
                    &prize_name,
                    &prize_tier,
                    selected_id,
                    selected_bib,
                    selected_name,
                    selected_cat,
                    pool_size as i64,
                    &batch_id,
                    b_idx,
                    b_tot,
                    &now
                ],
            ).map_err(|e| e.to_string())?;

            let log_id = Uuid::new_v4().to_string();
            let details = format!(
                "CSPRNG Multi-Draw [{}/{}]: Selected Bib {} ({}) for Prize '{}' (Batch ID {})",
                b_idx, b_tot, selected_bib, selected_name, prize_name, batch_id
            );
            let _ = tx.execute(
                "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, created_at)
                 VALUES (?1, 'EXECUTE_MULTI_DRAW', 'draw', ?2, ?3, ?4)",
                params![&log_id, &draw_id, &details, &now],
            );

            results.push(DrawRecordData {
                id: draw_id,
                prize_id: prize_id.to_string(),
                prize_name: prize_name.clone(),
                prize_tier: prize_tier.clone(),
                participant_id: selected_id.clone(),
                bib_number_snapshot: selected_bib.clone(),
                participant_name_snapshot: selected_name.clone(),
                category_snapshot: selected_cat.clone(),
                candidate_pool_size: pool_size as i64,
                draw_status: "pending_confirmation".to_string(),
                invalidation_reason: None,
                call_status: "pending_call".to_string(),
                call_notes: None,
                skip_reason: None,
                called_at: None,
                receipt_status: "pending".to_string(),
                receipt_id: None,
                draw_batch_id: Some(batch_id.clone()),
                batch_index: Some(b_idx),
                batch_total: Some(b_tot),
                drawn_at: now.clone(),
                confirmed_at: None,
            });
        }

        tx.commit().map_err(|e| e.to_string())?;

        Ok(results)
    }

    pub fn execute_secure_draw(&self, prize_id: &str) -> DbResult<DrawRecordData> {
        let mut list = self.execute_multi_draw(prize_id, 1)?;
        list.pop().ok_or_else(|| "Failed to execute draw".to_string())
    }

    pub fn confirm_winner(&self, draw_id: &str) -> DbResult<bool> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let now = Utc::now().to_rfc3339();

        let (prize_id, bib, name): (String, String, String) = tx.query_row(
            "SELECT prize_id, bib_number_snapshot, participant_name_snapshot FROM draws WHERE id = ?1",
            params![draw_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        ).map_err(|e| e.to_string())?;

        let affected = tx.execute(
            "UPDATE draws SET draw_status = 'confirmed', call_status = 'confirmed', confirmed_at = ?1 WHERE id = ?2 AND draw_status = 'pending_confirmation'",
            params![&now, draw_id],
        ).map_err(|e| e.to_string())?;

        if affected > 0 {
            tx.execute(
                "UPDATE prizes SET remaining_quantity = MAX(0, remaining_quantity - 1) WHERE id = ?1",
                params![&prize_id],
            ).map_err(|e| e.to_string())?;

            let log_id = Uuid::new_v4().to_string();
            let details = format!("Confirmed winner Bib {} ({}) for Draw ID {}", bib, name, draw_id);
            let _ = tx.execute(
                "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, created_at)
                 VALUES (?1, 'CONFIRM_WINNER', 'draw', ?2, ?3, ?4)",
                params![&log_id, draw_id, &details, &now],
            );
        }

        tx.commit().map_err(|e| e.to_string())?;
        Ok(affected > 0)
    }



    pub fn invalidate_winner(&self, draw_id: &str, reason: &str) -> DbResult<bool> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let now = Utc::now().to_rfc3339();

        let (bib, name): (String, String) = tx.query_row(
            "SELECT bib_number_snapshot, participant_name_snapshot FROM draws WHERE id = ?1",
            params![draw_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        ).map_err(|e| e.to_string())?;

        let affected = tx.execute(
            "UPDATE draws SET draw_status = 'invalidated', invalidation_reason = ?1 WHERE id = ?2",
            params![reason, draw_id],
        ).map_err(|e| e.to_string())?;

        if affected > 0 {
            let log_id = Uuid::new_v4().to_string();
            let details = format!(
                "Invalidated winner Bib {} ({}) - Reason: {}",
                bib, name, reason
            );
            let _ = tx.execute(
                "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, created_at)
                 VALUES (?1, 'INVALIDATE_WINNER', 'draw', ?2, ?3, ?4)",
                params![&log_id, draw_id, &details, &now],
            );
        }

        tx.commit().map_err(|e| e.to_string())?;
        Ok(affected > 0)
    }



    pub fn get_draw_history(&self) -> DbResult<Vec<DrawRecordData>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT d.id, d.prize_id, COALESCE(d.prize_name_snapshot, p.name), COALESCE(d.prize_tier_snapshot, p.prize_tier), d.participant_id, d.bib_number_snapshot, 
                    d.participant_name_snapshot, d.category_snapshot, d.candidate_pool_size, 
                    d.draw_status, d.invalidation_reason, d.drawn_at, d.confirmed_at,
                    COALESCE(d.call_status, 'pending_call'), d.call_notes, d.skip_reason, d.called_at,
                    COALESCE(d.receipt_status, 'pending'), d.receipt_id, d.draw_batch_id, d.batch_index, d.batch_total
             FROM draws d
             JOIN prizes p ON d.prize_id = p.id
             ORDER BY d.drawn_at DESC"
        ).map_err(|e| e.to_string())?;

        let rows = stmt.query_map([], |row| {
            Ok(DrawRecordData {
                id: row.get(0)?,
                prize_id: row.get(1)?,
                prize_name: row.get(2)?,
                prize_tier: row.get(3)?,
                participant_id: row.get(4)?,
                bib_number_snapshot: row.get(5)?,
                participant_name_snapshot: row.get(6)?,
                category_snapshot: row.get(7)?,
                candidate_pool_size: row.get(8)?,
                draw_status: row.get(9)?,
                invalidation_reason: row.get(10)?,
                drawn_at: row.get(11)?,
                confirmed_at: row.get(12)?,
                call_status: row.get(13)?,
                call_notes: row.get(14)?,
                skip_reason: row.get(15)?,
                called_at: row.get(16)?,
                receipt_status: row.get(17)?,
                receipt_id: row.get(18)?,
                draw_batch_id: row.get(19)?,
                batch_index: row.get(20)?,
                batch_total: row.get(21)?,
            })
        }).map_err(|e| e.to_string())?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| e.to_string())?);
        }
        Ok(list)
    }

    pub fn get_audit_logs(&self, limit: usize) -> DbResult<Vec<AuditLogRecord>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, action, entity_type, entity_id, details, actor_username, actor_role, client_ip, previous_value, new_value, COALESCE(result, 'success'), created_at 
             FROM audit_logs ORDER BY created_at DESC LIMIT ?1"
        ).map_err(|e| e.to_string())?;

        let rows = stmt.query_map(params![limit as i64], |row| {
            Ok(AuditLogRecord {
                id: row.get(0)?,
                action: row.get(1)?,
                entity_type: row.get(2)?,
                entity_id: row.get(3)?,
                details: row.get(4)?,
                actor_username: row.get(5).ok(),
                actor_role: row.get(6).ok(),
                client_ip: row.get(7).ok(),
                previous_value: row.get(8).ok(),
                new_value: row.get(9).ok(),
                result: row.get::<_, String>(10).unwrap_or_else(|_| "success".to_string()),
                created_at: row.get(11)?,
            })
        }).map_err(|e| e.to_string())?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| e.to_string())?);
        }
        Ok(list)
    }

    pub fn get_settings(&self) -> DbResult<DrawSettingsRecord> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT id, event_name, event_subtitle, event_logo_url, allow_multiple_wins, 
                    animation_duration_seconds, countdown_seconds, accent_color, sound_enabled, 
                    bgm_volume, sfx_volume, animation_config_json
             FROM draw_settings WHERE id = 'default'",
            [],
            |r| {
                let multiple_wins: i64 = r.get(4)?;
                let sound_on: i64 = r.get(8)?;
                Ok(DrawSettingsRecord {
                    id: r.get(0)?,
                    event_name: r.get(1)?,
                    event_subtitle: r.get(2)?,
                    event_logo_url: r.get(3)?,
                    allow_multiple_wins: multiple_wins != 0,
                    animation_duration_seconds: r.get(5)?,
                    countdown_seconds: r.get(6)?,
                    accent_color: r.get(7)?,
                    sound_enabled: sound_on != 0,
                    bgm_volume: r.get(9)?,
                    sfx_volume: r.get(10)?,
                    animation_config_json: r.get(11)?,
                })
            },
        ).map_err(|e| e.to_string())
    }

    pub fn update_settings(&self, settings: DrawSettingsRecord) -> DbResult<bool> {
        let conn = self.conn.lock().unwrap();
        let affected = conn.execute(
            "UPDATE draw_settings 
             SET event_name = ?1, event_subtitle = ?2, event_logo_url = ?3, allow_multiple_wins = ?4,
                 animation_duration_seconds = ?5, countdown_seconds = ?6, accent_color = ?7,
                 sound_enabled = ?8, bgm_volume = ?9, sfx_volume = ?10, animation_config_json = ?11
             WHERE id = 'default'",
            params![
                &settings.event_name,
                &settings.event_subtitle,
                &settings.event_logo_url,
                if settings.allow_multiple_wins { 1 } else { 0 },
                settings.animation_duration_seconds,
                settings.countdown_seconds,
                &settings.accent_color,
                if settings.sound_enabled { 1 } else { 0 },
                settings.bgm_volume,
                settings.sfx_volume,
                &settings.animation_config_json,
            ],
        ).map_err(|e| e.to_string())?;
        Ok(affected > 0)
    }


    pub fn update_winner_call_status(
        &self,
        draw_id: &str,
        status: &str,
        notes: Option<String>,
        skip_reason: Option<String>,
    ) -> DbResult<bool> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let now = Utc::now().to_rfc3339();

        let (prize_id, bib, name, curr_draw_status, curr_call_status): (String, String, String, String, String) = tx.query_row(
            "SELECT prize_id, bib_number_snapshot, participant_name_snapshot, draw_status, COALESCE(call_status, 'pending_call') FROM draws WHERE id = ?1",
            params![draw_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        ).map_err(|e| e.to_string())?;

        let mut called_at_update = None;
        if status == "called" {
            called_at_update = Some(now.clone());
        }

        let affected = if let Some(ref c_at) = called_at_update {
            tx.execute(
                "UPDATE draws SET call_status = ?1, call_notes = ?2, skip_reason = ?3, called_at = ?4 WHERE id = ?5",
                params![status, notes.as_deref(), skip_reason.as_deref(), c_at, draw_id],
            ).map_err(|e| e.to_string())?
        } else {
            tx.execute(
                "UPDATE draws SET call_status = ?1, call_notes = ?2, skip_reason = ?3 WHERE id = ?4",
                params![status, notes.as_deref(), skip_reason.as_deref(), draw_id],
            ).map_err(|e| e.to_string())?
        };

        if affected > 0 {
            if status == "skipped" && curr_call_status != "skipped" {
                if curr_draw_status == "confirmed" {
                    tx.execute(
                        "UPDATE prizes SET remaining_quantity = MIN(quantity, remaining_quantity + 1) WHERE id = ?1",
                        params![&prize_id],
                    ).map_err(|e| e.to_string())?;
                }
            } else if status == "confirmed" && curr_call_status == "skipped" {
                tx.execute(
                    "UPDATE prizes SET remaining_quantity = MAX(0, remaining_quantity - 1) WHERE id = ?1",
                    params![&prize_id],
                ).map_err(|e| e.to_string())?;
            }

            let log_id = Uuid::new_v4().to_string();
            let details = format!(
                "Winner Call Status updated to '{}' for Bib {} ({}) - Reason/Notes: {}",
                status, bib, name, skip_reason.as_deref().or(notes.as_deref()).unwrap_or("N/A")
            );
            let _ = tx.execute(
                "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, created_at)
                 VALUES (?1, 'UPDATE_CALL_STATUS', 'draw', ?2, ?3, ?4)",
                params![&log_id, draw_id, &details, &now],
            );
        }

        tx.commit().map_err(|e| e.to_string())?;
        Ok(affected > 0)
    }

    pub fn get_receipts(&self) -> DbResult<Vec<PrizeReceiptRecord>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, receipt_number, draw_id, event_name, participant_name, bib_number,
                    prize_name, prize_category, recipient_id_card, handover_date, recipient_signature,
                    authorized_staff, authorized_staff_signature, status, notes, created_at, updated_at
             FROM prize_receipts
             ORDER BY created_at DESC"
        ).map_err(|e| e.to_string())?;

        let rows = stmt.query_map([], |row| {
            Ok(PrizeReceiptRecord {
                id: row.get(0)?,
                receipt_number: row.get(1)?,
                draw_id: row.get(2)?,
                event_name: row.get(3)?,
                participant_name: row.get(4)?,
                bib_number: row.get(5)?,
                prize_name: row.get(6)?,
                prize_category: row.get(7)?,
                recipient_id_card: row.get(8).ok(),
                handover_date: row.get(9)?,
                recipient_signature: row.get(10)?,
                authorized_staff: row.get(11)?,
                authorized_staff_signature: row.get(12)?,
                status: row.get(13)?,
                notes: row.get(14)?,
                created_at: row.get(15)?,
                updated_at: row.get(16)?,
            })
        }).map_err(|e| e.to_string())?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| e.to_string())?);
        }
        Ok(list)
    }

    pub fn create_receipt(&self, input: PrizeReceiptInput) -> DbResult<PrizeReceiptRecord> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        let existing_count: i64 = tx.query_row(
            "SELECT COUNT(*) FROM prize_receipts WHERE draw_id = ?1",
            params![&input.draw_id],
            |r| r.get(0),
        ).unwrap_or(0);

        if existing_count > 0 {
            return Err("A prize receipt has already been created for this draw award".to_string());
        }

        let (bib, name, cat, prize_name, _prize_tier, draw_status, call_status): (String, String, String, String, String, String, String) = tx.query_row(
            "SELECT d.bib_number_snapshot, d.participant_name_snapshot, d.category_snapshot, p.name, p.prize_tier, d.draw_status, COALESCE(d.call_status, 'pending_call')
             FROM draws d JOIN prizes p ON d.prize_id = p.id WHERE d.id = ?1",
            params![&input.draw_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)),
        ).map_err(|e| format!("Draw not found: {}", e))?;

        if draw_status != "confirmed" {
            return Err("Cannot generate prize receipt for an unconfirmed or invalidated draw".to_string());
        }
        if call_status == "skipped" {
            return Err("Cannot generate prize receipt for a skipped winner".to_string());
        }

        let event_title: String = tx.query_row(
            "SELECT event_name FROM draw_settings WHERE id = 'default'",
            [],
            |r| r.get(0),
        ).unwrap_or_else(|_| "BCA x CitraLand Marathon 2026".to_string());

        let total_receipts: i64 = tx.query_row("SELECT COUNT(*) FROM prize_receipts", [], |r| r.get(0)).unwrap_or(0);
        let receipt_number = format!("REC-2026-{:04}", total_receipts + 1);

        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        let handover_date = input.handover_date.unwrap_or_else(|| now.clone());
        let status = input.status.unwrap_or_else(|| "issued".to_string());

        let final_event_name = input.event_name.unwrap_or(event_title);
        let final_participant = input.participant_name.unwrap_or(name);
        let final_bib = input.bib_number.unwrap_or(bib);
        let final_prize_name = input.prize_name.unwrap_or(prize_name);
        let final_category = input.prize_category.unwrap_or(cat);

        tx.execute(
            "INSERT INTO prize_receipts (id, receipt_number, draw_id, event_name, participant_name, bib_number, prize_name, prize_category, recipient_id_card, handover_date, recipient_signature, authorized_staff, authorized_staff_signature, status, notes, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16)",
            params![
                &id,
                &receipt_number,
                &input.draw_id,
                &final_event_name,
                &final_participant,
                &final_bib,
                &final_prize_name,
                &final_category,
                input.recipient_id_card.as_deref(),
                &handover_date,
                input.recipient_signature.as_deref(),
                &input.authorized_staff,
                input.authorized_staff_signature.as_deref(),
                &status,
                input.notes.as_deref(),
                &now,
            ],
        ).map_err(|e| e.to_string())?;

        let _ = tx.execute(
            "UPDATE draws SET receipt_status = ?1, receipt_id = ?2, version = version + 1, updated_at = ?3 WHERE id = ?4",
            params![&status, &id, &now, &input.draw_id],
        );

        let log_id = Uuid::new_v4().to_string();
        let details = format!(
            "Generated Prize Receipt {} for Bib {} ({}) - Prize: {}",
            receipt_number, final_bib, final_participant, final_prize_name
        );
        let _ = tx.execute(
            "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, created_at)
             VALUES (?1, 'CREATE_RECEIPT', 'receipt', ?2, ?3, ?4)",
            params![&log_id, &id, &details, &now],
        );

        tx.commit().map_err(|e| e.to_string())?;

        Ok(PrizeReceiptRecord {
            id,
            receipt_number,
            draw_id: input.draw_id,
            event_name: final_event_name,
            participant_name: final_participant,
            bib_number: final_bib,
            prize_name: final_prize_name,
            prize_category: final_category,
            recipient_id_card: input.recipient_id_card,
            handover_date,
            recipient_signature: input.recipient_signature,
            authorized_staff: input.authorized_staff,
            authorized_staff_signature: input.authorized_staff_signature,
            status,
            notes: input.notes,
            created_at: now.clone(),
            updated_at: now,
        })
    }

    pub fn update_receipt(
        &self,
        id: &str,
        status: &str,
        notes: Option<String>,
        recipient_signature: Option<String>,
        authorized_staff_signature: Option<String>,
    ) -> DbResult<bool> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let now = Utc::now().to_rfc3339();

        let (draw_id, receipt_number): (String, String) = tx.query_row(
            "SELECT draw_id, receipt_number FROM prize_receipts WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        ).map_err(|e| e.to_string())?;

        let affected = tx.execute(
            "UPDATE prize_receipts SET status = ?1, notes = COALESCE(?2, notes),
                    recipient_signature = COALESCE(?3, recipient_signature),
                    authorized_staff_signature = COALESCE(?4, authorized_staff_signature),
                    version = version + 1,
                    updated_at = ?5
             WHERE id = ?6",
            params![status, notes.as_deref(), recipient_signature.as_deref(), authorized_staff_signature.as_deref(), &now, id],
        ).map_err(|e| e.to_string())?;

        if affected > 0 {
            let _ = tx.execute(
                "UPDATE draws SET receipt_status = ?1, version = version + 1, updated_at = ?2 WHERE id = ?3",
                params![status, &now, &draw_id],
            );
            let log_id = Uuid::new_v4().to_string();
            let details = format!("Updated Prize Receipt {} status to '{}'", receipt_number, status);
            let _ = tx.execute(
                "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, created_at)
                 VALUES (?1, 'UPDATE_RECEIPT', 'receipt', ?2, ?3, ?4)",
                params![&log_id, id, &details, &now],
            );
        }

        tx.commit().map_err(|e| e.to_string())?;
        Ok(affected > 0)
    }

    pub fn auth_login(&self, username: &str, password: &str) -> DbResult<UserRecord> {
        let clean_username = username.trim();
        let conn = self.conn.lock().unwrap();
        let query_res = conn.query_row(
            "SELECT id, username, password_hash, salt, full_name, role, is_active,
                    COALESCE(must_change_password, 0), COALESCE(password_status, 'set'),
                    password_changed_at, COALESCE(token_version, 1),
                    created_at, updated_at, last_login_at
             FROM users WHERE username = ?1 COLLATE NOCASE",
            [clean_username],
            |row| {
                let active_int: i64 = row.get(6)?;
                let must_change_int: i64 = row.get(7)?;
                Ok((
                    UserRecord {
                        id: row.get(0)?,
                        username: row.get(1)?,
                        password_hash: String::new(),
                        salt: String::new(),
                        full_name: row.get(4)?,
                        role: row.get(5)?,
                        is_active: active_int != 0,
                        must_change_password: must_change_int != 0,
                        password_status: row.get(8)?,
                        password_changed_at: row.get(9)?,
                        token_version: row.get(10)?,
                        created_at: row.get(11)?,
                        updated_at: row.get(12)?,
                        last_login_at: row.get(13)?,
                    },
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                ))
            },
        );

        let (mut user, stored_hash, salt) = match query_res {
            Ok(v) => v,
            Err(_) => return Err("Invalid username or password".to_string()),
        };

        let (password_ok, needs_rehash) = verify_password_any(password, &stored_hash, &salt);
        if !password_ok {
            return Err("Invalid username or password".to_string());
        }

        if !user.is_active {
            return Err("This account is currently deactivated. Contact your administrator.".to_string());
        }

        let now = Utc::now().to_rfc3339();
        if needs_rehash {
            if let Ok(new_argon_hash) = hash_password_argon2id(password) {
                let _ = conn.execute(
                    "UPDATE users SET password_hash = ?1, salt = 'argon2id', last_login_at = ?2, updated_at = ?2 WHERE id = ?3",
                    params![&new_argon_hash, &now, &user.id],
                );
            } else {
                let _ = conn.execute("UPDATE users SET last_login_at = ?1 WHERE id = ?2", params![&now, &user.id]);
            }
        } else {
            let _ = conn.execute("UPDATE users SET last_login_at = ?1 WHERE id = ?2", params![&now, &user.id]);
        }
        user.last_login_at = Some(now);

        Ok(user)
    }

    pub fn get_users(&self) -> DbResult<Vec<UserRecord>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, username, full_name, role, is_active,
                    COALESCE(must_change_password, 0), COALESCE(password_status, 'set'),
                    password_changed_at, COALESCE(token_version, 1),
                    created_at, updated_at, last_login_at
             FROM users ORDER BY created_at ASC"
        ).map_err(|e| e.to_string())?;

        let rows = stmt.query_map([], |row| {
            let active_int: i64 = row.get(4)?;
            let must_change_int: i64 = row.get(5)?;
            Ok(UserRecord {
                id: row.get(0)?,
                username: row.get(1)?,
                password_hash: String::new(),
                salt: String::new(),
                full_name: row.get(2)?,
                role: row.get(3)?,
                is_active: active_int != 0,
                must_change_password: must_change_int != 0,
                password_status: row.get(6)?,
                password_changed_at: row.get(7)?,
                token_version: row.get(8)?,
                created_at: row.get(9)?,
                updated_at: row.get(10)?,
                last_login_at: row.get(11)?,
            })
        }).map_err(|e| e.to_string())?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| e.to_string())?);
        }
        Ok(list)
    }

    pub fn create_user(&self, input: UserInput) -> DbResult<UserRecord> {
        let conn = self.conn.lock().unwrap();
        let username_clean = input.username.trim();
        if username_clean.is_empty() {
            return Err("Username cannot be empty".to_string());
        }
        let role_clean = input.role.trim();
        if !is_valid_role(role_clean) {
            return Err(format!("Unsupported role '{}'", role_clean));
        }
        let pass = input
            .password
            .as_deref()
            .map(|p| p.trim())
            .filter(|p| !p.is_empty())
            .ok_or_else(|| "Password is required".to_string())?;
        if pass.len() < 8 {
            return Err("Password must be at least 8 characters".to_string());
        }

        let id = Uuid::new_v4().to_string();
        let hash = hash_password_argon2id(pass)?;
        let now = Utc::now().to_rfc3339();
        let active = if input.is_active.unwrap_or(true) { 1 } else { 0 };
        let must_change = if input.must_change_password.unwrap_or(false) { 1 } else { 0 };
        let pwd_status = if must_change != 0 { "temporary" } else { "set" };

        conn.execute(
            "INSERT INTO users (id, username, password_hash, salt, full_name, role, is_active, token_version, must_change_password, password_status, password_changed_at, created_at, updated_at)
             VALUES (?1, ?2, ?3, 'argon2id', ?4, ?5, ?6, 1, ?7, ?8, ?9, ?9, ?9)",
            params![&id, username_clean, &hash, input.full_name.trim(), role_clean, active, must_change, pwd_status, &now],
        ).map_err(|e| {
            if e.to_string().contains("UNIQUE") {
                format!("Username '{}' is already taken", username_clean)
            } else {
                e.to_string()
            }
        })?;

        Ok(UserRecord {
            id,
            username: username_clean.to_string(),
            password_hash: String::new(),
            salt: String::new(),
            full_name: input.full_name.trim().to_string(),
            role: role_clean.to_string(),
            is_active: active != 0,
            must_change_password: must_change != 0,
            password_status: pwd_status.to_string(),
            password_changed_at: Some(now.clone()),
            token_version: 1,
            created_at: now.clone(),
            updated_at: now,
            last_login_at: None,
        })
    }

    pub fn update_user(&self, id: &str, input: UserInput) -> DbResult<bool> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now().to_rfc3339();
        let role_clean = input.role.trim();
        if !is_valid_role(role_clean) {
            return Err(format!("Unsupported role '{}'", role_clean));
        }
        let active = if input.is_active.unwrap_or(true) { 1 } else { 0 };
        let username_clean = input.username.trim();
        if username_clean.is_empty() {
            return Err("Username cannot be empty".to_string());
        }

        if let Some(ref pass) = input.password {
            if !pass.trim().is_empty() {
                if pass.trim().len() < 8 {
                    return Err("Password must be at least 8 characters".to_string());
                }
                let hash = hash_password_argon2id(pass.trim())?;
                let must_change = if input.must_change_password.unwrap_or(false) { 1 } else { 0 };
                let pwd_status = if must_change != 0 { "temporary" } else { "set" };
                let affected = conn.execute(
                    "UPDATE users SET username = ?1, full_name = ?2, role = ?3, is_active = ?4, password_hash = ?5, salt = 'argon2id', must_change_password = ?6, password_status = ?7, password_changed_at = ?8, token_version = token_version + 1, updated_at = ?8
                     WHERE id = ?9",
                    params![username_clean, input.full_name.trim(), role_clean, active, &hash, must_change, pwd_status, &now, id],
                ).map_err(|e| {
                    if e.to_string().contains("UNIQUE") {
                        format!("Username '{}' is already taken", username_clean)
                    } else {
                        e.to_string()
                    }
                })?;
                return Ok(affected > 0);
            }
        }

        let affected = conn.execute(
            "UPDATE users SET username = ?1, full_name = ?2, role = ?3, is_active = ?4, token_version = CASE WHEN ?4 = 0 THEN token_version + 1 ELSE token_version END, updated_at = ?5 WHERE id = ?6",
            params![username_clean, input.full_name.trim(), role_clean, active, &now, id],
        ).map_err(|e| {
            if e.to_string().contains("UNIQUE") {
                format!("Username '{}' is already taken", username_clean)
            } else {
                e.to_string()
            }
        })?;
        Ok(affected > 0)
    }

    pub fn delete_user(&self, id: &str) -> DbResult<bool> {
        let conn = self.conn.lock().unwrap();
        let affected = conn.execute("DELETE FROM users WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
        Ok(affected > 0)
    }

    pub fn get_user_by_id(&self, id: &str) -> DbResult<Option<UserRecord>> {
        let conn = self.conn.lock().unwrap();
        let res = conn.query_row(
            "SELECT id, username, full_name, role, is_active,
                    COALESCE(must_change_password, 0), COALESCE(password_status, 'set'),
                    password_changed_at, COALESCE(token_version, 1),
                    created_at, updated_at, last_login_at
             FROM users WHERE id = ?1",
            params![id],
            |row| {
                let active_int: i64 = row.get(4)?;
                let must_change_int: i64 = row.get(5)?;
                Ok(UserRecord {
                    id: row.get(0)?,
                    username: row.get(1)?,
                    password_hash: String::new(),
                    salt: String::new(),
                    full_name: row.get(2)?,
                    role: row.get(3)?,
                    is_active: active_int != 0,
                    must_change_password: must_change_int != 0,
                    password_status: row.get(6)?,
                    password_changed_at: row.get(7)?,
                    token_version: row.get(8)?,
                    created_at: row.get(9)?,
                    updated_at: row.get(10)?,
                    last_login_at: row.get(11)?,
                })
            },
        );
        match res {
            Ok(u) => Ok(Some(u)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn record_audit_log_full(
        &self,
        action: &str,
        entity_type: &str,
        entity_id: Option<&str>,
        details: &str,
        previous_value: Option<&str>,
        new_value: Option<&str>,
        result: &str,
        actor: &ActorContext,
    ) -> DbResult<()> {
        let conn = self.conn.lock().unwrap();
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, actor_username, actor_role, client_ip, previous_value, new_value, result, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                &id,
                action,
                entity_type,
                entity_id,
                details,
                actor.username.as_deref(),
                actor.role.as_deref(),
                actor.client_ip.as_deref(),
                previous_value,
                new_value,
                result,
                &now
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn record_audit_log(
        &self,
        action: &str,
        entity_type: &str,
        entity_id: Option<&str>,
        details: &str,
        actor: &ActorContext,
    ) -> DbResult<()> {
        self.record_audit_log_full(
            action,
            entity_type,
            entity_id,
            details,
            None,
            None,
            "success",
            actor,
        )
    }

    pub fn get_prize_by_id(&self, prize_id: &str) -> DbResult<Option<PrizeRecord>> {
        let conn = self.conn.lock().unwrap();
        let res = conn.query_row(
            "SELECT id, name, description, image_path, prize_tier, quantity, remaining_quantity, display_order, animation_style, COALESCE(status, 'active'), created_at, updated_at, image_settings_json
             FROM prizes WHERE id = ?1",
            params![prize_id],
            |row| {
                Ok(PrizeRecord {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    description: row.get(2)?,
                    image_path: row.get(3)?,
                    prize_tier: row.get(4)?,
                    quantity: row.get(5)?,
                    remaining_quantity: row.get(6)?,
                    display_order: row.get(7)?,
                    animation_style: row.get(8)?,
                    status: row.get(9)?,
                    created_at: row.get(10)?,
                    updated_at: row.get(11)?,
                    image_settings_json: row.get(12).ok(),
                })
            },
        );
        match res {
            Ok(p) => Ok(Some(p)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn get_draw_by_id(&self, draw_id: &str) -> DbResult<Option<DrawRecordData>> {
        let conn = self.conn.lock().unwrap();
        let res = conn.query_row(
            "SELECT d.id, d.prize_id, COALESCE(d.prize_name_snapshot, p.name), COALESCE(d.prize_tier_snapshot, p.prize_tier), d.participant_id, d.bib_number_snapshot,
                    d.participant_name_snapshot, d.category_snapshot, d.candidate_pool_size,
                    d.draw_status, d.invalidation_reason, d.drawn_at, d.confirmed_at,
                    COALESCE(d.call_status, 'pending_call'), d.call_notes, d.skip_reason, d.called_at,
                    COALESCE(d.receipt_status, 'pending'), d.receipt_id, d.draw_batch_id, d.batch_index, d.batch_total
             FROM draws d
             JOIN prizes p ON d.prize_id = p.id
             WHERE d.id = ?1",
            params![draw_id],
            |row| {
                Ok(DrawRecordData {
                    id: row.get(0)?,
                    prize_id: row.get(1)?,
                    prize_name: row.get(2)?,
                    prize_tier: row.get(3)?,
                    participant_id: row.get(4)?,
                    bib_number_snapshot: row.get(5)?,
                    participant_name_snapshot: row.get(6)?,
                    category_snapshot: row.get(7)?,
                    candidate_pool_size: row.get(8)?,
                    draw_status: row.get(9)?,
                    invalidation_reason: row.get(10)?,
                    drawn_at: row.get(11)?,
                    confirmed_at: row.get(12)?,
                    call_status: row.get(13)?,
                    call_notes: row.get(14)?,
                    skip_reason: row.get(15)?,
                    called_at: row.get(16)?,
                    receipt_status: row.get(17)?,
                    receipt_id: row.get(18)?,
                    draw_batch_id: row.get(19)?,
                    batch_index: row.get(20)?,
                    batch_total: row.get(21)?,
                })
            },
        );
        match res {
            Ok(d) => Ok(Some(d)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn get_receipt_by_id(&self, receipt_id: &str) -> DbResult<Option<PrizeReceiptRecord>> {
        let conn = self.conn.lock().unwrap();
        let res = conn.query_row(
            "SELECT id, receipt_number, draw_id, event_name, participant_name, bib_number,
                    prize_name, prize_category, recipient_id_card, handover_date, recipient_signature,
                    authorized_staff, authorized_staff_signature, status, notes, created_at, updated_at
             FROM prize_receipts WHERE id = ?1",
            params![receipt_id],
            |row| {
                Ok(PrizeReceiptRecord {
                    id: row.get(0)?,
                    receipt_number: row.get(1)?,
                    draw_id: row.get(2)?,
                    event_name: row.get(3)?,
                    participant_name: row.get(4)?,
                    bib_number: row.get(5)?,
                    prize_name: row.get(6)?,
                    prize_category: row.get(7)?,
                    recipient_id_card: row.get(8).ok(),
                    handover_date: row.get(9)?,
                    recipient_signature: row.get(10)?,
                    authorized_staff: row.get(11)?,
                    authorized_staff_signature: row.get(12)?,
                    status: row.get(13)?,
                    notes: row.get(14)?,
                    created_at: row.get(15)?,
                    updated_at: row.get(16)?,
                })
            },
        );
        match res {
            Ok(r) => Ok(Some(r)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn reorder_prizes(&self, ordered_ids: Vec<String>) -> DbResult<Vec<PrizeRecord>> {
        {
            let mut conn = self.conn.lock().unwrap();
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            let now = Utc::now().to_rfc3339();
            for (idx, pid) in ordered_ids.iter().enumerate() {
                tx.execute(
                    "UPDATE prizes SET display_order = ?1, version = version + 1, updated_at = ?2 WHERE id = ?3",
                    params![idx as i64, &now, pid],
                )
                .map_err(|e| e.to_string())?;
            }
            let log_id = Uuid::new_v4().to_string();
            let _ = tx.execute(
                "INSERT INTO audit_logs (id, action, entity_type, details, created_at)
                 VALUES (?1, 'REORDER_PRIZES', 'prize', ?2, ?3)",
                params![&log_id, format!("Reordered {} prizes", ordered_ids.len()), &now],
            );
            tx.commit().map_err(|e| e.to_string())?;
        }
        self.get_prizes()
    }

    pub fn get_stage_public_data(&self) -> DbResult<StagePublicData> {
        let confirmed_winners: Vec<DrawRecordData> = self
            .get_draw_history()?
            .into_iter()
            .filter(|d| d.draw_status == "confirmed")
            .collect();

        let conn = self.conn.lock().unwrap();
        let allow_multiple: bool = conn
            .query_row(
                "SELECT allow_multiple_wins FROM draw_settings WHERE id = 'default'",
                [],
                |r| Ok(r.get::<_, i64>(0)? != 0),
            )
            .unwrap_or(false);

        let mut query = "SELECT bib_number FROM participants WHERE eligibility_status = 'eligible'".to_string();
        if !allow_multiple {
            query.push_str(" AND id NOT IN (SELECT participant_id FROM draws WHERE draw_status = 'confirmed' AND (call_status IS NULL OR call_status != 'skipped'))");
        }
        query.push_str(" ORDER BY bib_number ASC");

        let mut stmt = conn.prepare(&query).map_err(|e| e.to_string())?;
        let bibs_iter = stmt.query_map([], |row| row.get::<_, String>(0)).map_err(|e| e.to_string())?;
        let mut all_bibs = Vec::new();
        for b in bibs_iter {
            all_bibs.push(b.map_err(|e| e.to_string())?);
        }
        let eligible_pool_count = all_bibs.len();
        let sample_bibs = all_bibs.into_iter().take(240).collect();

        Ok(StagePublicData {
            confirmed_winners,
            eligible_pool_count,
            sample_bibs,
        })
    }

    pub fn get_stage_state(&self) -> DbResult<Option<StageStateRecord>> {
        let conn = self.conn.lock().unwrap();
        let res = conn.query_row(
            "SELECT payload_json, revision, updated_at FROM stage_state WHERE id = 'current'",
            [],
            |row| {
                Ok(StageStateRecord {
                    payload_json: row.get(0)?,
                    revision: row.get(1)?,
                    updated_at: row.get(2)?,
                })
            },
        );
        match res {
            Ok(rec) => Ok(Some(rec)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn set_stage_state(&self, payload_json: &str) -> DbResult<StageStateRecord> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let prev_rev: i64 = tx
            .query_row(
                "SELECT revision FROM stage_state WHERE id = 'current'",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let next_rev = prev_rev + 1;
        let now = Utc::now().to_rfc3339();
        tx.execute(
            "INSERT INTO stage_state (id, payload_json, revision, updated_at)
             VALUES ('current', ?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, revision = excluded.revision, updated_at = excluded.updated_at",
            params![payload_json, next_rev, &now],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(StageStateRecord {
            payload_json: payload_json.to_string(),
            revision: next_rev,
            updated_at: now,
        })
    }

    pub fn get_idempotency(&self, key: &str, method: &str, path: &str) -> DbResult<Option<(u16, String)>> {
        let conn = self.conn.lock().unwrap();
        let res = conn.query_row(
            "SELECT status_code, response_json FROM idempotency_keys WHERE key = ?1 AND method = ?2 AND path = ?3",
            params![key, method, path],
            |r| Ok((r.get::<_, i64>(0)? as u16, r.get::<_, String>(1)?)),
        );
        match res {
            Ok(pair) => Ok(Some(pair)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn store_idempotency(
        &self,
        key: &str,
        method: &str,
        path: &str,
        actor: Option<&str>,
        status_code: u16,
        response_json: &str,
    ) -> DbResult<()> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT OR IGNORE INTO idempotency_keys (key, method, path, actor, status_code, response_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![key, method, path, actor, status_code as i64, response_json, &now],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn create_backup(&self, trigger_type: &str) -> DbResult<BackupRecord> {
        let backup_dir = self
            .backup_dir
            .clone()
            .or_else(|| self.db_path.as_ref().and_then(|p| p.parent().map(|d| d.join("backups"))))
            .ok_or_else(|| "Backups are not supported on in-memory databases".to_string())?;

        std::fs::create_dir_all(&backup_dir).map_err(|e| e.to_string())?;
        let now_utc = Utc::now();
        let stamp = now_utc.format("%Y%m%d_%H%M%S_%3f");
        let file_name = if trigger_type == "pre_migration" {
            format!("pre_migration_v{}_{}.sqlite", LATEST_SCHEMA_VERSION, stamp)
        } else {
            format!("grand_bib_draw_{}_{}.sqlite", trigger_type, stamp)
        };
        let target_path = backup_dir.join(&file_name);

        {
            let conn = self.conn.lock().unwrap();
            let mut dst = Connection::open(&target_path).map_err(|e| e.to_string())?;
            {
                let backup = Backup::new(&conn, &mut dst).map_err(|e| e.to_string())?;
                backup
                    .run_to_completion(100, Duration::from_millis(5), None)
                    .map_err(|e| e.to_string())?;
            }
            let check_str: String = dst
                .query_row("PRAGMA integrity_check", [], |r| r.get(0))
                .unwrap_or_else(|_| "error".to_string());
            if check_str.to_lowercase() != "ok" {
                let _ = std::fs::remove_file(&target_path);
                return Err(format!("Backup integrity check failed: {}", check_str));
            }
        }

        let size_bytes = std::fs::metadata(&target_path)
            .map(|m| m.len() as i64)
            .unwrap_or(0);
        let id = Uuid::new_v4().to_string();
        let created_at = now_utc.to_rfc3339();
        let path_str = target_path.to_string_lossy().to_string();

        // Only write to backup_history if schema_migrations / backup_history already exists
        {
            let conn = self.conn.lock().unwrap();
            let has_hist: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='backup_history'",
                    [],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            if has_hist > 0 {
                let _ = conn.execute(
                    "INSERT INTO backup_history (id, file_name, file_path, size_bytes, trigger_type, integrity_status, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, 'ok', ?6)",
                    params![&id, &file_name, &path_str, size_bytes, trigger_type, &created_at],
                );
            }
        }

        Self::prune_old_backups(&backup_dir, 25);

        Ok(BackupRecord {
            id,
            file_name,
            file_path: path_str,
            size_bytes,
            trigger_type: trigger_type.to_string(),
            integrity_status: "ok".to_string(),
            created_at,
        })
    }

    fn prune_old_backups(backup_dir: &Path, keep_count: usize) {
        if let Ok(entries) = std::fs::read_dir(backup_dir) {
            let mut files: Vec<(String, PathBuf)> = entries
                .filter_map(|e| e.ok())
                .filter_map(|e| {
                    let name = e.file_name().to_string_lossy().to_string();
                    if name.ends_with(".sqlite") && !name.starts_with("pre_migration_") {
                        Some((name, e.path()))
                    } else {
                        None
                    }
                })
                .collect();
            files.sort_by(|a, b| b.0.cmp(&a.0));
            if files.len() > keep_count {
                for (_, old_path) in files.into_iter().skip(keep_count) {
                    let _ = std::fs::remove_file(old_path);
                }
            }
        }
    }

    pub fn list_backups(&self) -> DbResult<Vec<BackupRecord>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn
            .prepare(
                "SELECT id, file_name, file_path, size_bytes, trigger_type, integrity_status, created_at
                 FROM backup_history ORDER BY created_at DESC LIMIT 50",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(BackupRecord {
                    id: row.get(0)?,
                    file_name: row.get(1)?,
                    file_path: row.get(2)?,
                    size_bytes: row.get(3)?,
                    trigger_type: row.get(4)?,
                    integrity_status: row.get(5)?,
                    created_at: row.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn verify_integrity(&self) -> DbResult<IntegrityReport> {
        let conn = self.conn.lock().unwrap();
        let integrity_check: String = conn
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .unwrap_or_else(|e| format!("error: {}", e));

        let mut fk_violations = 0usize;
        if let Ok(mut stmt) = conn.prepare("PRAGMA foreign_key_check") {
            if let Ok(mut rows) = stmt.query([]) {
                while let Ok(Some(_)) = rows.next() {
                    fk_violations += 1;
                }
            }
        }

        let schema_version: i64 = conn
            .query_row("SELECT COALESCE(MAX(version), 0) FROM schema_migrations", [], |r| r.get(0))
            .unwrap_or(0);
        let participants_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM participants", [], |r| r.get(0))
            .unwrap_or(0);
        let prizes_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM prizes", [], |r| r.get(0))
            .unwrap_or(0);
        let draws_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM draws", [], |r| r.get(0))
            .unwrap_or(0);
        let receipts_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM prize_receipts", [], |r| r.get(0))
            .unwrap_or(0);
        let users_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))
            .unwrap_or(0);
        let audit_logs_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM audit_logs", [], |r| r.get(0))
            .unwrap_or(0);

        Ok(IntegrityReport {
            ok: integrity_check.to_lowercase() == "ok" && fk_violations == 0,
            integrity_check,
            foreign_key_violations: fk_violations,
            schema_version,
            participants_count,
            prizes_count,
            draws_count,
            receipts_count,
            users_count,
            audit_logs_count,
            checked_at: Utc::now().to_rfc3339(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_in_memory_db_and_leading_zero_bib() {
        let db = Database::new_in_memory().expect("Failed to initialize in-memory SQLite");
        
        // Insert participant with leading zero
        let p = db.insert_participant(ParticipantInput {
            bib_number: "0007".to_string(),
            full_name: "James Bond".to_string(),
            category: "42K Full Marathon".to_string(),
            eligibility_status: Some("eligible".to_string()),
        }).expect("Failed to insert participant");

        assert_eq!(p.bib_number, "0007");

        let stats = db.get_participant_stats().expect("Failed to get stats");
        assert_eq!(stats.total, 1);
        assert_eq!(stats.eligible, 1);
    }

    #[test]
    fn test_batch_import_and_duplicate_detection() {
        let db = Database::new_in_memory().expect("Failed to initialize in-memory SQLite");
        
        let batch = vec![
            ParticipantInput {
                bib_number: "0100".to_string(),
                full_name: "Runner One".to_string(),
                category: "21K".to_string(),
                eligibility_status: Some("eligible".to_string()),
            },
            ParticipantInput {
                bib_number: "0101".to_string(),
                full_name: "Runner Two".to_string(),
                category: "21K".to_string(),
                eligibility_status: Some("eligible".to_string()),
            },
            ParticipantInput {
                bib_number: "0100".to_string(), // Duplicate
                full_name: "Runner One Updated".to_string(),
                category: "21K".to_string(),
                eligibility_status: Some("eligible".to_string()),
            },
        ];

        let res = db.batch_import_participants(batch, true).expect("Batch import failed");
        assert_eq!(res.imported_count, 2);
        assert_eq!(res.updated_count, 1);

        let list = db.get_participants(None, None, None, None, None).expect("Failed to query");
        assert_eq!(list.len(), 2);
        let updated_runner = list.iter().find(|p| p.bib_number == "0100").unwrap();
        assert_eq!(updated_runner.full_name, "Runner One Updated");
    }

    #[test]
    fn test_secure_draw_and_multiple_win_rule() {
        let db = Database::new_in_memory().expect("Failed to initialize in-memory SQLite");

        // Insert prize
        let prize = db.insert_prize(PrizeInput {
            name: "Grand Trophy".to_string(),
            description: "Championship Trophy".to_string(),
            image_path: None,
            image_settings_json: None,
            image_settings: None,
            prize_tier: "grand".to_string(),
            quantity: 1,
            display_order: Some(0),
            animation_style: None,
            status: None,
        }).expect("Failed to insert prize");

        // Insert 3 candidates
        db.insert_participant(ParticipantInput {
            bib_number: "0001".to_string(),
            full_name: "Runner A".to_string(),
            category: "42K".to_string(),
            eligibility_status: Some("eligible".to_string()),
        }).unwrap();

        db.insert_participant(ParticipantInput {
            bib_number: "0002".to_string(),
            full_name: "Runner B".to_string(),
            category: "42K".to_string(),
            eligibility_status: Some("eligible".to_string()),
        }).unwrap();

        // 1. Execute Draw
        let draw = db.execute_secure_draw(&prize.id).expect("Draw failed");
        assert_eq!(draw.draw_status, "pending_confirmation");
        assert_eq!(draw.candidate_pool_size, 2);

        // 2. Confirm Winner
        let confirmed = db.confirm_winner(&draw.id).expect("Confirm failed");
        assert!(confirmed);

        let prizes_after = db.get_prizes().unwrap();
        let target_prize = prizes_after.iter().find(|p| p.id == prize.id).unwrap();
        assert_eq!(target_prize.remaining_quantity, 0);

        // 3. Trying to draw with 0 remaining stock must fail
        let draw_again = db.execute_secure_draw(&prize.id);
        assert!(draw_again.is_err());
    }

    #[test]
    fn test_animation_config_persistence_and_1000_dummy_seed() {
        let db = Database::new_in_memory().expect("Failed to initialize in-memory SQLite");
        db.seed_initial_dummy_participants_if_empty(1000)
            .expect("Failed to seed 1000 dummy participants");

        let stats = db.get_participant_stats().expect("Failed to read stats");
        assert_eq!(stats.total, 1000);
        assert_eq!(stats.eligible, 1000);

        let first = db
            .get_participants(Some("000001".to_string()), None, None, Some(1), Some(0))
            .expect("Query failed");
        assert_eq!(first.len(), 1);
        assert_eq!(first[0].bib_number, "000001");

        let last = db
            .get_participants(Some("001000".to_string()), None, None, Some(1), Some(0))
            .expect("Query failed");
        assert_eq!(last.len(), 1);
        assert_eq!(last[0].bib_number, "001000");

        let mut settings = db.get_settings().expect("Failed to get settings");
        let cfg_json = r#"{"spinDuration":12,"spinSpeed":1500,"direction":"left-to-right"}"#;
        settings.animation_config_json = Some(cfg_json.to_string());
        db.update_settings(settings).expect("Failed to update settings");

        let reloaded = db.get_settings().expect("Failed to reload settings");
        assert_eq!(reloaded.animation_config_json.as_deref(), Some(cfg_json));
    }

    #[test]
    fn test_prize_archive_and_active_draw_protection() {
        let db = Database::new_in_memory().expect("Failed to initialize in-memory SQLite");

        let p_unused = db.insert_prize(PrizeInput {
            name: "Unused Prize".to_string(),
            description: "Can be deleted".to_string(),
            image_path: None,
            image_settings_json: None,
            image_settings: None,
            prize_tier: "lucky".to_string(),
            quantity: 2,
            display_order: Some(10),
            animation_style: None,
            status: None,
        }).unwrap();

        // Unused prize is permanently deleted
        assert!(db.delete_prize(&p_unused.id).unwrap());
        assert!(db.get_prizes().unwrap().iter().all(|p| p.id != p_unused.id));

        // Prize with active pending draw cannot be deleted until confirmed/invalidated
        let p_active = db.insert_prize(PrizeInput {
            name: "Active Draw Prize".to_string(),
            description: "Has history".to_string(),
            image_path: None,
            image_settings_json: None,
            image_settings: None,
            prize_tier: "main".to_string(),
            quantity: 2,
            display_order: Some(11),
            animation_style: None,
            status: None,
        }).unwrap();

        db.insert_participant(ParticipantInput {
            bib_number: "0099".to_string(),
            full_name: "Test Runner".to_string(),
            category: "10K".to_string(),
            eligibility_status: Some("eligible".to_string()),
        }).unwrap();

        let draw = db.execute_secure_draw(&p_active.id).unwrap();
        assert!(db.delete_prize(&p_active.id).is_err());

        // Confirm draw -> deleting prize must archive it and preserve draw history
        db.confirm_winner(&draw.id).unwrap();
        assert!(db.delete_prize(&p_active.id).unwrap());

        let prizes_after = db.get_prizes().unwrap();
        let archived = prizes_after.iter().find(|p| p.id == p_active.id).unwrap();
        assert_eq!(archived.status.as_deref(), Some("archived"));

        let history = db.get_draw_history().unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].prize_id, p_active.id);
    }

    #[test]
    fn test_multi_draw_and_call_status_and_receipts() {
        let db = Database::new_in_memory().expect("In-memory SQLite");

        // 1. Seed users test
        let users = db.get_users().expect("Get users");
        assert_eq!(users.len(), 4);
        assert!(users.iter().any(|u| u.username == "operator" && u.role == "crm_operator"));
        assert!(users.iter().any(|u| u.username == "caller" && u.role == "calling_officer"));
        assert!(users.iter().any(|u| u.username == "receipt" && u.role == "receipt_officer"));
        assert!(users.iter().any(|u| u.username == "overview" && u.role == "overview_viewer"));

        let login_res = db.auth_login("operator", "Operator2026!").expect("Login operator");
        assert_eq!(login_res.role, "crm_operator");

        let bad_login = db.auth_login("operator", "WrongPass");
        assert!(bad_login.is_err());

        // 2. Insert 5 participants
        for i in 1..=5 {
            db.insert_participant(ParticipantInput {
                bib_number: format!("{:04}", i),
                full_name: format!("Runner {}", i),
                category: "21K Half Marathon".to_string(),
                eligibility_status: Some("eligible".to_string()),
            }).unwrap();
        }

        // Insert prize with quantity 5
        let prize = db.insert_prize(PrizeInput {
            name: "GPS Sports Smartwatch".to_string(),
            description: "Prize description".to_string(),
            image_path: None,
            image_settings_json: None,
            image_settings: None,
            prize_tier: "special".to_string(),
            quantity: 5,
            display_order: Some(1),
            animation_style: None,
            status: None,
        }).unwrap();

        // 3. Multi-draw with 3 winners
        let multi_draw = db.execute_multi_draw(&prize.id, 3).expect("Multi draw 3 winners");
        assert_eq!(multi_draw.len(), 3);
        let batch_id = multi_draw[0].draw_batch_id.as_ref().unwrap();
        assert_eq!(multi_draw[1].draw_batch_id.as_ref().unwrap(), batch_id);
        assert_eq!(multi_draw[2].draw_batch_id.as_ref().unwrap(), batch_id);
        assert_eq!(multi_draw[0].batch_index, Some(1));
        assert_eq!(multi_draw[0].batch_total, Some(3));
        assert_eq!(multi_draw[1].batch_index, Some(2));
        assert_eq!(multi_draw[2].batch_index, Some(3));

        // Confirm winner 1
        let w1 = &multi_draw[0];
        db.confirm_winner(&w1.id).unwrap();

        // 4. Update call status
        db.update_winner_call_status(&w1.id, "called", Some("Called on stage 1st time".to_string()), None).unwrap();
        let history = db.get_draw_history().unwrap();
        let h1 = history.iter().find(|d| d.id == w1.id).unwrap();
        assert_eq!(h1.call_status, "called");

        // 5. Generate Receipt
        let receipt = db.create_receipt(PrizeReceiptInput {
            draw_id: w1.id.clone(),
            event_name: None,
            participant_name: None,
            bib_number: None,
            prize_name: None,
            prize_category: None,
            recipient_id_card: Some("3578010101010001".to_string()),
            handover_date: None,
            recipient_signature: Some("sig_data".to_string()),
            authorized_staff: "Officer Jane".to_string(),
            authorized_staff_signature: None,
            status: Some("handed_over".to_string()),
            notes: Some("All verified".to_string()),
        }).expect("Create receipt");
        assert_eq!(receipt.status, "handed_over");
        assert_eq!(receipt.recipient_id_card.as_deref(), Some("3578010101010001"));
        assert!(receipt.receipt_number.starts_with("REC-2026-"));

        // Duplicate receipt must fail
        assert!(db.create_receipt(PrizeReceiptInput {
            draw_id: w1.id.clone(),
            authorized_staff: "Officer Jane".to_string(),
            event_name: None,
            participant_name: None,
            bib_number: None,
            prize_name: None,
            prize_category: None,
            recipient_id_card: None,
            handover_date: None,
            recipient_signature: None,
            authorized_staff_signature: None,
            status: None,
            notes: None,
        }).is_err());

        // Cannot generate receipt for unconfirmed (pending_confirmation) winner w3
        let w3 = &multi_draw[2];
        assert!(db.create_receipt(PrizeReceiptInput {
            draw_id: w3.id.clone(),
            authorized_staff: "Officer Jane".to_string(),
            event_name: None,
            participant_name: None,
            bib_number: None,
            prize_name: None,
            prize_category: None,
            recipient_id_card: None,
            handover_date: None,
            recipient_signature: None,
            authorized_staff_signature: None,
            status: None,
            notes: None,
        }).is_err());

        // 6. Test Winner Skipped logic
        let w2 = &multi_draw[1];
        db.confirm_winner(&w2.id).unwrap(); // prize remaining is now 3
        let prizes_mid = db.get_prizes().unwrap();
        let p_mid = prizes_mid.iter().find(|p| p.id == prize.id).unwrap();
        assert_eq!(p_mid.remaining_quantity, 3);

        // Mark w2 as skipped -> restores 1 remaining slot
        db.update_winner_call_status(&w2.id, "skipped", None, Some("3 calls expired without response".to_string())).unwrap();
        let prizes_after_skip = db.get_prizes().unwrap();
        let p_after_skip = prizes_after_skip.iter().find(|p| p.id == prize.id).unwrap();
        assert_eq!(p_after_skip.remaining_quantity, 4);

        // Cannot generate receipt for skipped winner
        assert!(db.create_receipt(PrizeReceiptInput {
            draw_id: w2.id.clone(),
            authorized_staff: "Officer Jane".to_string(),
            event_name: None,
            participant_name: None,
            bib_number: None,
            prize_name: None,
            prize_category: None,
            recipient_id_card: None,
            handover_date: None,
            recipient_signature: None,
            authorized_staff_signature: None,
            status: None,
            notes: None,
        }).is_err());
    }

    #[test]
    fn test_safe_migration_backup_and_integrity_preservation() {
        let base_dir = std::env::temp_dir().join(format!("gbd_mig_test_{}", Uuid::new_v4()));
        let backup_dir = base_dir.join("backups");
        std::fs::create_dir_all(&base_dir).unwrap();
        let db_path = base_dir.join("legacy.sqlite");

        // Create a legacy v1 SQLite database without schema_migrations or v2 columns
        {
            let conn = Connection::open(&db_path).unwrap();
            conn.execute_batch("
                CREATE TABLE participants (id TEXT PRIMARY KEY, bib_number TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL, category TEXT NOT NULL, eligibility_status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
                CREATE TABLE prizes (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', image_path TEXT, prize_tier TEXT NOT NULL, quantity INTEGER NOT NULL, remaining_quantity INTEGER NOT NULL, display_order INTEGER NOT NULL, animation_style TEXT, created_at TEXT NOT NULL);
                CREATE TABLE draws (id TEXT PRIMARY KEY, prize_id TEXT NOT NULL, participant_id TEXT NOT NULL, bib_number_snapshot TEXT NOT NULL, participant_name_snapshot TEXT NOT NULL, category_snapshot TEXT NOT NULL, candidate_pool_size INTEGER NOT NULL, draw_status TEXT NOT NULL, invalidation_reason TEXT, drawn_at TEXT NOT NULL, confirmed_at TEXT);
                CREATE TABLE draw_settings (id TEXT PRIMARY KEY, event_name TEXT NOT NULL, event_subtitle TEXT NOT NULL, event_logo_url TEXT, allow_multiple_wins INTEGER NOT NULL DEFAULT 0, animation_duration_seconds REAL NOT NULL DEFAULT 10.0, countdown_seconds INTEGER NOT NULL DEFAULT 3, accent_color TEXT NOT NULL DEFAULT '#f5b942', sound_enabled INTEGER NOT NULL DEFAULT 0, bgm_volume REAL NOT NULL DEFAULT 0.65, sfx_volume REAL NOT NULL DEFAULT 0.85);
                CREATE TABLE audit_logs (id TEXT PRIMARY KEY, action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT, details TEXT NOT NULL, created_at TEXT NOT NULL);
                INSERT INTO participants VALUES ('p-legacy', '000777', 'Legacy Winner', '42K', 'eligible', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
                INSERT INTO prizes VALUES ('pr-legacy', 'Legacy Trophy', 'Desc', NULL, 'grand', 1, 0, 0, NULL, '2026-01-01T00:00:00Z');
                INSERT INTO draws VALUES ('d-legacy', 'pr-legacy', 'p-legacy', '000777', 'Legacy Winner', '42K', 1, 'confirmed', NULL, '2026-01-01T00:00:00Z', '2026-01-01T00:05:00Z');
                INSERT INTO audit_logs VALUES ('a-legacy', 'INITIAL_SEED_1000', 'participant', NULL, 'Preserved audit', '2026-01-01T00:00:00Z');
            ").unwrap();
        }

        // Open with new centralized DB manager -> triggers pre-migration backup + safe migration
        let db = Database::new_with_backup_dir(db_path.clone(), backup_dir.clone()).expect("Migration failed");
        let report = db.verify_integrity().expect("Integrity report failed");
        assert!(report.ok, "Integrity check must be ok");
        assert_eq!(report.schema_version, LATEST_SCHEMA_VERSION);
        assert_eq!(report.participants_count, 1);
        assert_eq!(report.prizes_count, 1);
        assert_eq!(report.draws_count, 1);
        assert_eq!(report.audit_logs_count, 1);

        let draws = db.get_draw_history().unwrap();
        assert_eq!(draws.len(), 1);
        assert_eq!(draws[0].bib_number_snapshot, "000777");

        // Pre-migration backup file must exist
        let pre_mig_files: Vec<_> = std::fs::read_dir(&backup_dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().starts_with("pre_migration_"))
            .collect();
        assert!(!pre_mig_files.is_empty(), "Pre-migration backup file must be created");

        // Online manual backup must succeed
        let snap = db.create_backup("manual").expect("Manual backup failed");
        assert_eq!(snap.integrity_status, "ok");
        assert!(snap.size_bytes > 0);
        assert_eq!(db.list_backups().unwrap().len(), 1);

        let _ = std::fs::remove_dir_all(&base_dir);
    }
}
