use argon2::{
    password_hash::{
        rand_core::OsRng as ArgonOsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString,
    },
    Argon2,
};
use chrono::{DateTime, Datelike, Duration as ChronoDuration, NaiveDateTime, Utc};
use rand::rngs::OsRng;
use rand::Rng;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{MySql, MySqlPool, QueryBuilder, Row, Transaction};
use std::collections::HashSet;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::time::Duration;
use uuid::Uuid;

pub use crate::mysql_config::{DbError, MySqlConfig, SanitizedDbSummary};

pub type DbResult<T> = std::result::Result<T, DbError>;

pub const LATEST_SCHEMA_VERSION: i64 = 3;

pub const VALID_ROLES: &[&str] = &[
    "crm_operator",
    "receipt_officer",
    "overview_viewer",
    "SUPER_ADMIN",
];

pub fn is_valid_role(role: &str) -> bool {
    VALID_ROLES.contains(&role)
}

pub(crate) fn now_utc_naive() -> NaiveDateTime {
    Utc::now().naive_utc()
}

pub(crate) fn naive_to_rfc3339(dt: NaiveDateTime) -> String {
    DateTime::<Utc>::from_naive_utc_and_offset(dt, Utc).to_rfc3339()
}

pub(crate) fn opt_naive_to_rfc3339(dt: Option<NaiveDateTime>) -> Option<String> {
    dt.map(naive_to_rfc3339)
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
        .map_err(|e| DbError::Internal(format!("Failed to hash password: {}", e)))
}

pub async fn hash_password_argon2id_async(password: String) -> DbResult<String> {
    tokio::task::spawn_blocking(move || hash_password_argon2id(&password))
        .await
        .map_err(|e| DbError::Internal(format!("Argon2id task failed: {}", e)))?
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
    (ok, ok)
}

pub async fn verify_password_any_async(
    password: String,
    stored_hash: String,
    legacy_salt: String,
) -> DbResult<(bool, bool)> {
    tokio::task::spawn_blocking(move || verify_password_any(&password, &stored_hash, &legacy_salt))
        .await
        .map_err(|e| DbError::Internal(format!("Password verify task failed: {}", e)))
}

#[derive(Clone)]
pub struct Database {
    pub pool: MySqlPool,
    pub backup_dir: Option<PathBuf>,
    pub data_dir: PathBuf,
    pub db_summary: SanitizedDbSummary,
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
    pub role: String,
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
pub struct PrizeTierPublicRecord {
    pub id: String,
    pub code: String,
    pub label: String,
    pub badge_tone: String,
    pub description: String,
    pub display_order: i64,
    pub is_active: bool,
    pub created_at: String,
    pub updated_at: String,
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

pub(crate) async fn with_mysql_retry<F, Fut, T>(mut op: F) -> DbResult<T>
where
    F: FnMut() -> Fut,
    Fut: Future<Output = DbResult<T>>,
{
    let mut attempt = 0u32;
    loop {
        attempt += 1;
        match op().await {
            Ok(v) => return Ok(v),
            Err(err) if err.is_transient_lock() && attempt < 3 => {
                tokio::time::sleep(Duration::from_millis(25 * attempt as u64)).await;
            }
            Err(err) => return Err(err),
        }
    }
}

fn sql_literal(val: Option<&str>) -> String {
    match val {
        None => "NULL".to_string(),
        Some(s) => {
            let escaped = s
                .replace('\\', "\\\\")
                .replace('\'', "\\'")
                .replace('\0', "\\0")
                .replace('\n', "\\n")
                .replace('\r', "\\r");
            format!("'{}'", escaped)
        }
    }
}

impl Database {
    pub async fn connect_mysql(cfg: &MySqlConfig) -> DbResult<Self> {
        if !cfg.data_dir.as_os_str().is_empty() {
            std::fs::create_dir_all(&cfg.data_dir).map_err(|e| {
                DbError::Config(format!(
                    "Failed to create data directory '{}': {}",
                    cfg.data_dir.display(),
                    e
                ))
            })?;
        }
        if !cfg.backup_dir.as_os_str().is_empty() {
            std::fs::create_dir_all(&cfg.backup_dir).map_err(|e| {
                DbError::Config(format!(
                    "Failed to create backup directory '{}': {}",
                    cfg.backup_dir.display(),
                    e
                ))
            })?;
        }

        let pool = cfg.connect_pool().await?;
        let db = Self {
            pool,
            backup_dir: Some(cfg.backup_dir.clone()),
            data_dir: cfg.data_dir.clone(),
            db_summary: cfg.sanitized_summary(),
        };

        db.run_migrations().await?;
        db.seed_defaults_if_empty().await?;
        db.seed_initial_dummy_participants_if_empty(1000).await?;
        db.sync_categories_from_participants().await?;
        Ok(db)
    }

    pub async fn connect_pool_raw(
        pool: MySqlPool,
        backup_dir: Option<PathBuf>,
        data_dir: PathBuf,
        summary: SanitizedDbSummary,
    ) -> DbResult<Self> {
        let db = Self {
            pool,
            backup_dir,
            data_dir,
            db_summary: summary,
        };
        db.run_migrations().await?;
        Ok(db)
    }

    pub async fn close(&self) {
        self.pool.close().await;
    }

    pub async fn run_migrations(&self) -> DbResult<()> {
        sqlx::migrate!("./migrations/mysql")
            .run(&self.pool)
            .await
            .map_err(|e| DbError::Database(format!("MySQL migration failed: {}", e)))?;
        Ok(())
    }

    pub async fn seed_defaults_if_empty(&self) -> DbResult<()> {
        let now = now_utc_naive();

        let user_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);

        let default_users = [
            (
                "operator",
                "Operator2026!",
                "CRM Operations Director",
                "crm_operator",
            ),
            (
                "receipt",
                "Receipt2026!",
                "Prize Handover Officer",
                "receipt_officer",
            ),
            (
                "overview",
                "Overview2026!",
                "Hasil Undian Display Board",
                "overview_viewer",
            ),
        ];

        if user_count == 0 {
            for (username, pass, full_name, role) in default_users {
                let id = Uuid::new_v4().to_string();
                let hash = hash_password_argon2id_async(pass.to_string()).await?;
                sqlx::query(
                    "INSERT IGNORE INTO users (id, username, password_hash, salt, full_name, role, is_active, token_version, must_change_password, password_status, password_changed_at, created_at, updated_at)
                     VALUES (?, ?, ?, 'argon2id', ?, ?, 1, 1, 0, 'set', ?, ?, ?)",
                )
                .bind(&id)
                .bind(username)
                .bind(&hash)
                .bind(full_name)
                .bind(role)
                .bind(now)
                .bind(now)
                .bind(now)
                .execute(&self.pool)
                .await?;
            }
        }

        let prize_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM prizes")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);

        if prize_count == 0 {
            let default_prizes = [
                (
                    "Lucky Runner Hydro Pack",
                    "High-performance hydration vest with soft flasks",
                    "lucky",
                    5i64,
                    0i64,
                ),
                (
                    "GPS Sports Smartwatch",
                    "Rugged titanium multisport GPS watch with sapphire crystal",
                    "special",
                    3i64,
                    1i64,
                ),
                (
                    "Carbon Racing SuperShoes",
                    "Elite championship carbon-plated marathon race footwear",
                    "main",
                    2i64,
                    2i64,
                ),
                (
                    "World Major Marathon Tour & Trophy",
                    "All-inclusive VIP race entry, luxury flights & grand winner trophy",
                    "grand",
                    1i64,
                    3i64,
                ),
            ];
            for (name, desc, tier, qty, order) in default_prizes {
                let id = Uuid::new_v4().to_string();
                sqlx::query(
                    "INSERT INTO prizes (id, name, description, prize_tier, quantity, remaining_quantity, display_order, status, version, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)",
                )
                .bind(&id)
                .bind(name)
                .bind(desc)
                .bind(tier)
                .bind(qty)
                .bind(qty)
                .bind(order)
                .bind(now)
                .bind(now)
                .execute(&self.pool)
                .await?;
            }
        }

        let tier_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM prize_tiers")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);
        if tier_count == 0 {
            let defaults = [
                ("tier-grand", "grand", "Grand Prize", "gold", "Pinnacle flagship marathon awards & exclusive celebration", 1i64),
                ("tier-main", "main", "Main Prize", "blue", "Featured primary event prizes", 2i64),
                ("tier-special", "special", "Special Prize", "teal", "Special category and performance prizes", 3i64),
                ("tier-lucky", "lucky", "Lucky Draw", "neutral", "General runner doorprize & appreciation tier", 4i64),
            ];
            for (id, code, label, tone, desc, order) in defaults {
                let _ = sqlx::query(
                    "INSERT IGNORE INTO prize_tiers (id, code, label, badge_tone, description, display_order, is_active, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)",
                )
                .bind(id)
                .bind(code)
                .bind(label)
                .bind(tone)
                .bind(desc)
                .bind(order)
                .bind(now)
                .bind(now)
                .execute(&self.pool)
                .await;
            }
        }

        Ok(())
    }

    pub(crate) async fn ensure_category_row_tx(
        tx: &mut Transaction<'_, MySql>,
        raw_name: &str,
    ) -> DbResult<()> {
        let clean = raw_name.trim();
        if clean.is_empty() {
            return Ok(());
        }
        let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM categories WHERE name = ?")
            .bind(clean)
            .fetch_one(&mut **tx)
            .await
            .unwrap_or(0);
        if exists == 0 {
            let max_order: i64 = sqlx::query_scalar(
                "SELECT CAST(COALESCE(MAX(display_order), -1) + 1 AS SIGNED) FROM categories",
            )
            .fetch_one(&mut **tx)
            .await
            .unwrap_or(0);
            let now = now_utc_naive();
            let id = Uuid::new_v4().to_string();
            sqlx::query(
                "INSERT IGNORE INTO categories (id, name, description, is_active, display_order, created_at, updated_at)
                 VALUES (?, ?, '', 1, ?, ?, ?)",
            )
            .bind(&id)
            .bind(clean)
            .bind(max_order)
            .bind(now)
            .bind(now)
            .execute(&mut **tx)
            .await?;
        }
        Ok(())
    }

    pub async fn sync_categories_from_participants(&self) -> DbResult<()> {
        let existing_cat_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM categories")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);
        if existing_cat_count == 0 {
            let names: Vec<String> = sqlx::query_scalar(
                "SELECT DISTINCT TRIM(category) FROM participants WHERE TRIM(category) != '' ORDER BY TRIM(category) ASC",
            )
            .fetch_all(&self.pool)
            .await?;

            let now = now_utc_naive();
            for (idx, name) in names.into_iter().enumerate() {
                let id = Uuid::new_v4().to_string();
                let _ = sqlx::query(
                    "INSERT IGNORE INTO categories (id, name, description, is_active, display_order, created_at, updated_at)
                     VALUES (?, ?, '', 1, ?, ?, ?)",
                )
                .bind(&id)
                .bind(&name)
                .bind(idx as i64)
                .bind(now)
                .bind(now)
                .execute(&self.pool)
                .await;
            }
        }
        Ok(())
    }

    pub async fn seed_initial_dummy_participants_if_empty(&self, count: usize) -> DbResult<()> {
        let existing_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM participants")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);
        if existing_count > 0 {
            return Ok(());
        }

        let already_seeded: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM audit_logs WHERE action = 'INITIAL_SEED_1000'",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap_or(0);
        if already_seeded > 0 {
            return Ok(());
        }

        let first_names = [
            "Aditya",
            "Budi",
            "Citra",
            "Dewi",
            "Eko",
            "Fajar",
            "Gita",
            "Hendra",
            "Indah",
            "Joko",
            "Kartika",
            "Lukman",
            "Maya",
            "Nadia",
            "Oka",
            "Putri",
            "Rizky",
            "Sari",
            "Taufik",
            "Utami",
            "Vino",
            "Wulan",
            "Yusuf",
            "Zahra",
            "Kevin",
            "Clarissa",
            "Daniel",
            "Michelle",
            "Jonathan",
            "Stephanie",
            "Bagus",
            "Rina",
        ];
        let last_names = [
            "Pratama",
            "Santoso",
            "Wijaya",
            "Kusuma",
            "Saputra",
            "Hidayat",
            "Nugroho",
            "Putra",
            "Lestari",
            "Wibowo",
            "Setiawan",
            "Gunawan",
            "Permata",
            "Halim",
            "Tanoto",
            "Siregar",
            "Nasution",
            "Mahendra",
            "Suryadi",
            "Kurniawan",
            "Hartono",
            "Chandra",
            "Susanto",
            "wardhana",
        ];
        let categories = [
            "5K Fun Run",
            "10K Challenge",
            "21K Half Marathon",
            "42K Full Marathon",
        ];

        let mut tx = self.pool.begin().await?;
        let now = now_utc_naive();

        let mut rows_to_insert = Vec::with_capacity(count);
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
            rows_to_insert.push((id, bib, full_name, category));
        }

        for chunk in rows_to_insert.chunks(250) {
            let mut qb: QueryBuilder<MySql> = QueryBuilder::new(
                "INSERT INTO participants (id, bib_number, full_name, category, eligibility_status, created_at, updated_at) ",
            );
            qb.push_values(chunk, |mut b, (id, bib, full_name, category)| {
                b.push_bind(id)
                    .push_bind(bib)
                    .push_bind(full_name)
                    .push_bind(*category)
                    .push_bind("eligible")
                    .push_bind(now)
                    .push_bind(now);
            });
            qb.build().execute(&mut *tx).await?;
        }

        let log_id = Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, result, created_at)
             VALUES (?, 'INITIAL_SEED_1000', 'participant', NULL, ?, 'success', ?)",
        )
        .bind(&log_id)
        .bind(format!(
            "Seeded {} dummy marathon participants (000001-{:06})",
            count, count
        ))
        .bind(now)
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;
        Ok(())
    }

    pub async fn get_participants(
        &self,
        search: Option<String>,
        category: Option<String>,
        eligibility: Option<String>,
        limit: Option<usize>,
        offset: Option<usize>,
    ) -> DbResult<Vec<ParticipantRecord>> {
        let mut qb: QueryBuilder<MySql> = QueryBuilder::new(
            "SELECT id, bib_number, full_name, category, eligibility_status, created_at, updated_at FROM participants WHERE 1=1",
        );

        if let Some(ref s) = search {
            if !s.trim().is_empty() {
                let pattern = format!("%{}%", s.trim());
                qb.push(" AND (bib_number LIKE ");
                qb.push_bind(pattern.clone());
                qb.push(" OR full_name LIKE ");
                qb.push_bind(pattern);
                qb.push(")");
            }
        }
        if let Some(ref cat) = category {
            if !cat.trim().is_empty() && cat != "all" {
                qb.push(" AND category = ");
                qb.push_bind(cat.trim().to_string());
            }
        }
        if let Some(ref el) = eligibility {
            if !el.trim().is_empty() && el != "all" {
                qb.push(" AND eligibility_status = ");
                qb.push_bind(el.trim().to_string());
            }
        }

        qb.push(" ORDER BY bib_number ASC");

        if let Some(lim) = limit {
            qb.push(" LIMIT ");
            qb.push_bind(lim as i64);
            if let Some(off) = offset {
                qb.push(" OFFSET ");
                qb.push_bind(off as i64);
            }
        }

        let rows = qb.build().fetch_all(&self.pool).await?;
        let mut result = Vec::with_capacity(rows.len());
        for row in rows {
            result.push(ParticipantRecord {
                id: row.try_get(0)?,
                bib_number: row.try_get(1)?,
                full_name: row.try_get(2)?,
                category: row.try_get(3)?,
                eligibility_status: row.try_get(4)?,
                created_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(5)?),
                updated_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(6)?),
            });
        }
        Ok(result)
    }

    pub async fn get_participant_stats(&self) -> DbResult<ParticipantStats> {
        let total: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM participants")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);
        let eligible: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM participants WHERE eligibility_status = 'eligible'",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap_or(0);
        let ineligible: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM participants WHERE eligibility_status = 'ineligible'",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap_or(0);
        let disqualified: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM participants WHERE eligibility_status = 'disqualified'",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap_or(0);
        let winners_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(DISTINCT participant_id) FROM draws WHERE draw_status = 'confirmed'",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap_or(0);

        Ok(ParticipantStats {
            total: total as usize,
            eligible: eligible as usize,
            ineligible: ineligible as usize,
            disqualified: disqualified as usize,
            winners_count: winners_count as usize,
        })
    }

    pub async fn get_categories(&self) -> DbResult<Vec<String>> {
        let cat_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM categories")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);
        if cat_count > 0 {
            let cats: Vec<String> = sqlx::query_scalar(
                "SELECT name FROM categories WHERE is_active = 1 ORDER BY display_order ASC, name ASC",
            )
            .fetch_all(&self.pool)
            .await?;
            Ok(cats)
        } else {
            let cats: Vec<String> = sqlx::query_scalar(
                "SELECT DISTINCT category FROM participants ORDER BY category ASC",
            )
            .fetch_all(&self.pool)
            .await?;
            Ok(cats)
        }
    }

    pub async fn insert_participant(&self, input: ParticipantInput) -> DbResult<ParticipantRecord> {
        let clean_bib = input.bib_number.trim().to_string();
        let clean_name = input.full_name.trim().to_string();
        let clean_cat = if input.category.trim().is_empty() {
            "General".to_string()
        } else {
            input.category.trim().to_string()
        };
        if clean_bib.is_empty() || clean_name.is_empty() {
            return Err(DbError::Validation(
                "Bib number and full name are required".to_string(),
            ));
        }

        let id = Uuid::new_v4().to_string();
        let now = now_utc_naive();
        let now_str = naive_to_rfc3339(now);
        let status = input
            .eligibility_status
            .unwrap_or_else(|| "eligible".to_string());

        let mut tx = self.pool.begin().await?;
        sqlx::query(
            "INSERT INTO participants (id, bib_number, full_name, category, eligibility_status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(&clean_bib)
        .bind(&clean_name)
        .bind(&clean_cat)
        .bind(&status)
        .bind(now)
        .bind(now)
        .execute(&mut *tx)
        .await?;

        let log_id = Uuid::new_v4().to_string();
        let details = format!("Added participant Bib: {}, Name: {}", clean_bib, clean_name);
        let _ = sqlx::query(
            "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, result, created_at)
             VALUES (?, 'CREATE_PARTICIPANT', 'participant', ?, ?, 'success', ?)",
        )
        .bind(&log_id)
        .bind(&id)
        .bind(&details)
        .bind(now)
        .execute(&mut *tx)
        .await;

        Self::ensure_category_row_tx(&mut tx, &clean_cat).await?;
        tx.commit().await?;

        Ok(ParticipantRecord {
            id,
            bib_number: clean_bib,
            full_name: clean_name,
            category: clean_cat,
            eligibility_status: status,
            created_at: now_str.clone(),
            updated_at: now_str,
        })
    }

    pub async fn update_participant(&self, id: &str, input: ParticipantInput) -> DbResult<bool> {
        let clean_bib = input.bib_number.trim().to_string();
        let clean_name = input.full_name.trim().to_string();
        let clean_cat = if input.category.trim().is_empty() {
            "General".to_string()
        } else {
            input.category.trim().to_string()
        };
        let status = input
            .eligibility_status
            .unwrap_or_else(|| "eligible".to_string());
        let now = now_utc_naive();

        let mut tx = self.pool.begin().await?;
        let res = sqlx::query(
            "UPDATE participants
             SET bib_number = ?, full_name = ?, category = ?, eligibility_status = ?, updated_at = ?
             WHERE id = ?",
        )
        .bind(&clean_bib)
        .bind(&clean_name)
        .bind(&clean_cat)
        .bind(&status)
        .bind(now)
        .bind(id)
        .execute(&mut *tx)
        .await?;

        if res.rows_affected() > 0 {
            Self::ensure_category_row_tx(&mut tx, &clean_cat).await?;
        }
        tx.commit().await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn set_participant_eligibility(&self, id: &str, status: &str) -> DbResult<bool> {
        let now = now_utc_naive();
        let res = sqlx::query(
            "UPDATE participants SET eligibility_status = ?, updated_at = ? WHERE id = ?",
        )
        .bind(status)
        .bind(now)
        .bind(id)
        .execute(&self.pool)
        .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn delete_participant(&self, id: &str) -> DbResult<bool> {
        let res = sqlx::query("DELETE FROM participants WHERE id = ?")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn clear_all_participants(&self) -> DbResult<usize> {
        let mut tx = self.pool.begin().await?;
        let res = sqlx::query("DELETE FROM participants")
            .execute(&mut *tx)
            .await?;
        let count = res.rows_affected() as usize;
        let now = now_utc_naive();
        let log_id = Uuid::new_v4().to_string();
        let _ = sqlx::query(
            "INSERT INTO audit_logs (id, action, entity_type, details, result, created_at)
             VALUES (?, 'CLEAR_PARTICIPANTS', 'participants', 'Cleared all participant records', 'success', ?)",
        )
        .bind(&log_id)
        .bind(now)
        .execute(&mut *tx)
        .await;
        tx.commit().await?;
        Ok(count)
    }

    /// Deletes ONLY participants not referenced by any historical draw (`NOT EXISTS (SELECT 1 FROM draws)`).
    /// Returns `(deleted_count, preserved_linked_count)` without ever bypassing foreign keys or touching draws.
    pub async fn clear_unlinked_participants(&self) -> DbResult<(usize, usize)> {
        let mut tx = self.pool.begin().await?;
        let preserved_linked: i64 = sqlx::query_scalar(
            "SELECT COUNT(DISTINCT p.id)
             FROM participants p
             INNER JOIN draws d ON d.participant_id = p.id",
        )
        .fetch_one(&mut *tx)
        .await?;

        let res = sqlx::query(
            "DELETE FROM participants
             WHERE NOT EXISTS (
                 SELECT 1 FROM draws d WHERE d.participant_id = participants.id
             )",
        )
        .execute(&mut *tx)
        .await?;
        let deleted = res.rows_affected() as usize;

        let now = now_utc_naive();
        let log_id = Uuid::new_v4().to_string();
        let details = format!(
            "Cleared {} unlinked participant(s); preserved {} draw-referenced participant(s)",
            deleted, preserved_linked
        );
        let _ = sqlx::query(
            "INSERT INTO audit_logs (id, action, entity_type, details, result, created_at)
             VALUES (?, 'CLEAR_UNLINKED_PARTICIPANTS', 'participants', ?, 'success', ?)",
        )
        .bind(&log_id)
        .bind(&details)
        .bind(now)
        .execute(&mut *tx)
        .await;

        tx.commit().await?;
        Ok((deleted, preserved_linked.max(0) as usize))
    }

    pub async fn batch_import_participants(
        &self,
        participants: Vec<ParticipantInput>,
        on_duplicate_update: bool,
    ) -> DbResult<ImportResult> {
        let mut tx = self.pool.begin().await?;
        let mut imported = 0usize;
        let mut updated = 0usize;
        let mut skipped = 0usize;
        let mut error_count = 0usize;
        let mut errors = Vec::new();
        let now = now_utc_naive();
        let mut touched_categories: HashSet<String> = HashSet::new();

        for (idx, p) in participants.into_iter().enumerate() {
            let bib = p.bib_number.trim().to_string();
            let name = p.full_name.trim().to_string();
            let cat_raw = p.category.trim();
            let status = p
                .eligibility_status
                .unwrap_or_else(|| "eligible".to_string());

            if bib.is_empty() {
                error_count += 1;
                errors.push(format!("Row {}: Bib number is missing or empty", idx + 1));
                continue;
            }
            if name.is_empty() {
                error_count += 1;
                errors.push(format!(
                    "Row {} (Bib {}): Full name is required",
                    idx + 1,
                    bib
                ));
                continue;
            }
            let cat = if cat_raw.is_empty() {
                "General".to_string()
            } else {
                cat_raw.to_string()
            };

            let existing_id: Option<String> =
                sqlx::query_scalar("SELECT id FROM participants WHERE bib_number = ? FOR UPDATE")
                    .bind(&bib)
                    .fetch_optional(&mut *tx)
                    .await?;

            match existing_id {
                Some(id) => {
                    if on_duplicate_update {
                        sqlx::query(
                            "UPDATE participants SET full_name = ?, category = ?, eligibility_status = ?, updated_at = ? WHERE id = ?",
                        )
                        .bind(&name)
                        .bind(&cat)
                        .bind(&status)
                        .bind(now)
                        .bind(&id)
                        .execute(&mut *tx)
                        .await?;
                        updated += 1;
                        touched_categories.insert(cat);
                    } else {
                        skipped += 1;
                    }
                }
                None => {
                    let new_id = Uuid::new_v4().to_string();
                    sqlx::query(
                        "INSERT INTO participants (id, bib_number, full_name, category, eligibility_status, created_at, updated_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?)",
                    )
                    .bind(&new_id)
                    .bind(&bib)
                    .bind(&name)
                    .bind(&cat)
                    .bind(&status)
                    .bind(now)
                    .bind(now)
                    .execute(&mut *tx)
                    .await?;
                    imported += 1;
                    touched_categories.insert(cat);
                }
            }
        }

        for cat in touched_categories {
            Self::ensure_category_row_tx(&mut tx, &cat).await?;
        }

        let log_id = Uuid::new_v4().to_string();
        let log_details = format!(
            "Batch imported: {} added, {} updated, {} skipped, {} errors",
            imported, updated, skipped, error_count
        );
        let _ = sqlx::query(
            "INSERT INTO audit_logs (id, action, entity_type, details, result, created_at)
             VALUES (?, 'BATCH_IMPORT', 'participants', ?, 'success', ?)",
        )
        .bind(&log_id)
        .bind(&log_details)
        .bind(now)
        .execute(&mut *tx)
        .await;

        tx.commit().await?;

        Ok(ImportResult {
            imported_count: imported,
            updated_count: updated,
            skipped_count: skipped,
            error_count,
            errors,
        })
    }

    pub async fn get_prize_tiers(&self) -> DbResult<Vec<PrizeTierPublicRecord>> {
        let rows = sqlx::query(
            "SELECT id, code, label, badge_tone, description, display_order, is_active, created_at, updated_at
             FROM prize_tiers
             ORDER BY display_order ASC, label ASC",
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for row in rows {
            list.push(PrizeTierPublicRecord {
                id: row.try_get(0)?,
                code: row.try_get(1)?,
                label: row.try_get(2)?,
                badge_tone: row.try_get(3)?,
                description: row.try_get(4)?,
                display_order: row.try_get(5)?,
                is_active: row.try_get(6)?,
                created_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(7)?),
                updated_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(8)?),
            });
        }
        Ok(list)
    }

    pub async fn get_prizes(&self) -> DbResult<Vec<PrizeRecord>> {
        let rows = sqlx::query(
            "SELECT id, name, description, image_path, prize_tier, quantity, remaining_quantity, display_order, animation_style, COALESCE(status, 'active'), created_at, updated_at, image_settings_json
             FROM prizes ORDER BY display_order ASC, created_at ASC",
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for row in rows {
            list.push(PrizeRecord {
                id: row.try_get(0)?,
                name: row.try_get(1)?,
                description: row.try_get(2)?,
                image_path: row.try_get(3)?,
                prize_tier: row.try_get(4)?,
                quantity: row.try_get(5)?,
                remaining_quantity: row.try_get(6)?,
                display_order: row.try_get(7)?,
                animation_style: row.try_get(8)?,
                status: row.try_get(9)?,
                created_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(10)?),
                updated_at: opt_naive_to_rfc3339(row.try_get::<Option<NaiveDateTime>, _>(11)?),
                image_settings_json: row.try_get(12)?,
            });
        }
        Ok(list)
    }

    pub async fn insert_prize(&self, input: PrizeInput) -> DbResult<PrizeRecord> {
        let id = Uuid::new_v4().to_string();
        let now = now_utc_naive();
        let now_str = naive_to_rfc3339(now);
        let status = match input.status.as_deref() {
            Some("archived") => "archived".to_string(),
            Some("disabled") | Some("inactive") => "disabled".to_string(),
            _ => "active".to_string(),
        };

        let mut tx = self.pool.begin().await?;
        let order = match input.display_order {
            Some(o) => o,
            None => sqlx::query_scalar::<_, i64>(
                "SELECT CAST(COALESCE(MAX(display_order), -1) + 1 AS SIGNED) FROM prizes",
            )
            .fetch_one(&mut *tx)
            .await
            .unwrap_or(0),
        };

        let img_settings_json = input
            .image_settings_json
            .or_else(|| input.image_settings.map(|v| v.to_string()));

        sqlx::query(
            "INSERT INTO prizes (id, name, description, image_path, image_settings_json, prize_tier, quantity, remaining_quantity, display_order, animation_style, status, version, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
        )
        .bind(&id)
        .bind(&input.name)
        .bind(&input.description)
        .bind(&input.image_path)
        .bind(&img_settings_json)
        .bind(&input.prize_tier)
        .bind(input.quantity)
        .bind(input.quantity)
        .bind(order)
        .bind(&input.animation_style)
        .bind(&status)
        .bind(now)
        .bind(now)
        .execute(&mut *tx)
        .await?;

        let log_id = Uuid::new_v4().to_string();
        let details = format!(
            "Created prize: {} (Tier: {}, Qty: {})",
            input.name, input.prize_tier, input.quantity
        );
        let _ = sqlx::query(
            "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, result, created_at)
             VALUES (?, 'CREATE_PRIZE', 'prize', ?, ?, 'success', ?)",
        )
        .bind(&log_id)
        .bind(&id)
        .bind(&details)
        .bind(now)
        .execute(&mut *tx)
        .await;

        tx.commit().await?;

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
            created_at: now_str.clone(),
            updated_at: Some(now_str),
        })
    }

    pub async fn update_prize(&self, id: &str, input: PrizeInput) -> DbResult<bool> {
        let img_settings_json = input
            .image_settings_json
            .or_else(|| input.image_settings.map(|v| v.to_string()));
        let name = input.name;
        let description = input.description;
        let image_path = input.image_path;
        let prize_tier = input.prize_tier;
        let quantity = input.quantity;
        let display_order = input.display_order;
        let animation_style = input.animation_style;
        let status = input.status;

        with_mysql_retry(|| async {
            let mut tx = self.pool.begin().await?;
            let now = now_utc_naive();

            let prize_row = sqlx::query(
                "SELECT COALESCE(status, 'active') FROM prizes WHERE id = ? FOR UPDATE",
            )
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
            let Some(prize_row) = prize_row else {
                return Ok(false);
            };
            let existing_status: String = prize_row.try_get(0)?;

            let confirmed_count: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM draws WHERE prize_id = ? AND draw_status = 'confirmed' AND (call_status IS NULL OR call_status <> 'skipped') FOR UPDATE",
            )
            .bind(id)
            .fetch_one(&mut *tx)
            .await
            .unwrap_or(0);

            if quantity < confirmed_count {
                return Err(DbError::Validation(format!(
                    "Cannot reduce prize quantity ({}) below already-confirmed winner count ({})",
                    quantity, confirmed_count
                )));
            }

            let new_remaining = std::cmp::max(0, quantity - confirmed_count);
            let next_status = match status.as_deref() {
                Some("archived") => "archived".to_string(),
                Some("disabled") | Some("inactive") => "disabled".to_string(),
                Some("active") => "active".to_string(),
                _ => existing_status,
            };

            let res = if let Some(order) = display_order {
                sqlx::query(
                    "UPDATE prizes
                     SET name = ?, description = ?, image_path = ?, image_settings_json = ?, prize_tier = ?, quantity = ?, remaining_quantity = ?, display_order = ?, animation_style = ?, status = ?, version = version + 1, updated_at = ?
                     WHERE id = ?",
                )
                .bind(&name)
                .bind(&description)
                .bind(&image_path)
                .bind(&img_settings_json)
                .bind(&prize_tier)
                .bind(quantity)
                .bind(new_remaining)
                .bind(order)
                .bind(&animation_style)
                .bind(&next_status)
                .bind(now)
                .bind(id)
                .execute(&mut *tx)
                .await?
            } else {
                sqlx::query(
                    "UPDATE prizes
                     SET name = ?, description = ?, image_path = ?, image_settings_json = ?, prize_tier = ?, quantity = ?, remaining_quantity = ?, animation_style = ?, status = ?, version = version + 1, updated_at = ?
                     WHERE id = ?",
                )
                .bind(&name)
                .bind(&description)
                .bind(&image_path)
                .bind(&img_settings_json)
                .bind(&prize_tier)
                .bind(quantity)
                .bind(new_remaining)
                .bind(&animation_style)
                .bind(&next_status)
                .bind(now)
                .bind(id)
                .execute(&mut *tx)
                .await?
            };

            tx.commit().await?;
            Ok(res.rows_affected() > 0)
        })
        .await
    }

    pub async fn delete_prize(&self, id: &str) -> DbResult<bool> {
        let mut tx = self.pool.begin().await?;
        let now = now_utc_naive();

        let exists: Option<String> =
            sqlx::query_scalar("SELECT id FROM prizes WHERE id = ? FOR UPDATE")
                .bind(id)
                .fetch_optional(&mut *tx)
                .await?;
        if exists.is_none() {
            return Ok(false);
        }

        let pending_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM draws WHERE prize_id = ? AND draw_status = 'pending_confirmation' FOR UPDATE",
        )
        .bind(id)
        .fetch_one(&mut *tx)
        .await
        .unwrap_or(0);
        if pending_count > 0 {
            return Err(DbError::Conflict(
                "Cannot delete or archive this prize while an active draw is pending confirmation. Complete or invalidate the active draw first.".to_string(),
            ));
        }

        let total_draws: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM draws WHERE prize_id = ? FOR UPDATE")
                .bind(id)
                .fetch_one(&mut *tx)
                .await
                .unwrap_or(0);

        if total_draws > 0 {
            let res = sqlx::query(
                "UPDATE prizes SET status = 'archived', version = version + 1, updated_at = ? WHERE id = ?",
            )
            .bind(now)
            .bind(id)
            .execute(&mut *tx)
            .await?;
            let log_id = Uuid::new_v4().to_string();
            let details = format!(
                "Archived prize {} (preserved {} historical draw records)",
                id, total_draws
            );
            let _ = sqlx::query(
                "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, result, created_at)
                 VALUES (?, 'ARCHIVE_PRIZE', 'prize', ?, ?, 'success', ?)",
            )
            .bind(&log_id)
            .bind(id)
            .bind(&details)
            .bind(now)
            .execute(&mut *tx)
            .await;
            tx.commit().await?;
            return Ok(res.rows_affected() > 0);
        }

        let res = sqlx::query("DELETE FROM prizes WHERE id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        if res.rows_affected() > 0 {
            let log_id = Uuid::new_v4().to_string();
            let details = format!("Permanently deleted unused prize {}", id);
            let _ = sqlx::query(
                "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, result, created_at)
                 VALUES (?, 'DELETE_PRIZE', 'prize', ?, ?, 'success', ?)",
            )
            .bind(&log_id)
            .bind(id)
            .bind(&details)
            .bind(now)
            .execute(&mut *tx)
            .await;
        }
        tx.commit().await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn execute_multi_draw(
        &self,
        prize_id: &str,
        quantity: usize,
    ) -> DbResult<Vec<DrawRecordData>> {
        if quantity == 0 {
            return Err(DbError::Validation(
                "Draw quantity must be at least 1".to_string(),
            ));
        }

        with_mysql_retry(|| async {
            let mut tx = self.pool.begin().await?;

            // Canonical Lock Order Step 1: draw_settings
            let allow_multiple_wins: bool = sqlx::query_scalar(
                "SELECT allow_multiple_wins FROM draw_settings WHERE id = 'default' FOR UPDATE",
            )
            .fetch_optional(&mut *tx)
            .await?
            .unwrap_or(false);

            // Canonical Lock Order Step 2: prizes row
            let prize_row = sqlx::query(
                "SELECT name, prize_tier, remaining_quantity, COALESCE(status, 'active')
                 FROM prizes WHERE id = ? FOR UPDATE",
            )
            .bind(prize_id)
            .fetch_optional(&mut *tx)
            .await?;

            let prize_row = match prize_row {
                Some(r) => r,
                None => return Err(DbError::NotFound("Prize not found".to_string())),
            };

            let prize_name: String = prize_row.try_get(0)?;
            let prize_tier: String = prize_row.try_get(1)?;
            let remaining_qty: i64 = prize_row.try_get(2)?;
            let prize_status: String = prize_row.try_get(3)?;

            if prize_status != "active" {
                return Err(DbError::Validation(format!(
                    "Prize '{}' is '{}' and cannot accept new draws",
                    prize_name, prize_status
                )));
            }

            // Canonical Lock Order Step 3: pending draws reservation check preventing concurrent oversell
            let pending_slots: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM draws WHERE prize_id = ? AND draw_status = 'pending_confirmation' AND (call_status IS NULL OR call_status <> 'skipped') FOR UPDATE",
            )
            .bind(prize_id)
            .fetch_one(&mut *tx)
            .await
            .unwrap_or(0);

            let effective_available = remaining_qty - pending_slots;
            if effective_available < (quantity as i64) {
                return Err(DbError::Validation(format!(
                    "Prize has only {} available remaining stock ({} total remaining, {} pending confirmation), cannot draw {} winners",
                    effective_available.max(0), remaining_qty, pending_slots, quantity
                )));
            }

            let candidate_rows = if allow_multiple_wins {
                sqlx::query(
                    "SELECT id, bib_number, full_name, category
                     FROM participants
                     WHERE eligibility_status = 'eligible'
                       AND id NOT IN (
                         SELECT participant_id
                         FROM draws
                         WHERE prize_id = ? AND draw_status <> 'invalidated'
                       )
                     ORDER BY bib_number ASC",
                )
                .bind(prize_id)
                .fetch_all(&mut *tx)
                .await?
            } else {
                sqlx::query(
                    "SELECT id, bib_number, full_name, category
                     FROM participants
                     WHERE eligibility_status = 'eligible'
                       AND id NOT IN (
                         SELECT participant_id
                         FROM draws
                         WHERE draw_status = 'confirmed' OR draw_status = 'pending_confirmation'
                       )
                     ORDER BY bib_number ASC",
                )
                .fetch_all(&mut *tx)
                .await?
            };

            let mut eligible_pool: Vec<(String, String, String, String)> =
                Vec::with_capacity(candidate_rows.len());
            for row in candidate_rows {
                eligible_pool.push((
                    row.try_get(0)?,
                    row.try_get(1)?,
                    row.try_get(2)?,
                    row.try_get(3)?,
                ));
            }

            let pool_size = eligible_pool.len();
            if pool_size < quantity {
                return Err(DbError::Validation(format!(
                    "Insufficient eligible candidates: {} available, {} requested",
                    pool_size, quantity
                )));
            }

            let mut chosen_indices: Vec<usize> = Vec::with_capacity(quantity);
            {
                let mut rng = OsRng;
                let mut available_indices: Vec<usize> = (0..pool_size).collect();
                for _ in 0..quantity {
                    let pick_idx = rng.gen_range(0..available_indices.len());
                    chosen_indices.push(available_indices.swap_remove(pick_idx));
                }
            }

            let batch_id = Uuid::new_v4().to_string();
            let now = now_utc_naive();
            let now_str = naive_to_rfc3339(now);
            let mut results = Vec::with_capacity(quantity);

            for (idx, &pool_idx) in chosen_indices.iter().enumerate() {
                let (selected_id, selected_bib, selected_name, selected_cat) = &eligible_pool[pool_idx];
                let draw_id = Uuid::new_v4().to_string();
                let b_idx = (idx + 1) as i64;
                let b_tot = quantity as i64;

                sqlx::query(
                    "INSERT INTO draws (id, prize_id, prize_name_snapshot, prize_tier_snapshot, participant_id, bib_number_snapshot, participant_name_snapshot, category_snapshot, candidate_pool_size, draw_status, call_status, receipt_status, draw_batch_id, batch_index, batch_total, drawn_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_confirmation', 'pending_call', 'pending', ?, ?, ?, ?)",
                )
                .bind(&draw_id)
                .bind(prize_id)
                .bind(&prize_name)
                .bind(&prize_tier)
                .bind(selected_id)
                .bind(selected_bib)
                .bind(selected_name)
                .bind(selected_cat)
                .bind(pool_size as i64)
                .bind(&batch_id)
                .bind(b_idx)
                .bind(b_tot)
                .bind(now)
                .execute(&mut *tx)
                .await?;

                let log_id = Uuid::new_v4().to_string();
                let details = format!(
                    "CSPRNG Multi-Draw [{}/{}]: Selected Bib {} ({}) for Prize '{}' (Batch ID {})",
                    b_idx, b_tot, selected_bib, selected_name, prize_name, batch_id
                );
                let _ = sqlx::query(
                    "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, result, created_at)
                     VALUES (?, 'EXECUTE_MULTI_DRAW', 'draw', ?, ?, 'success', ?)",
                )
                .bind(&log_id)
                .bind(&draw_id)
                .bind(&details)
                .bind(now)
                .execute(&mut *tx)
                .await;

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
                    drawn_at: now_str.clone(),
                    confirmed_at: None,
                });
            }

            tx.commit().await?;
            Ok(results)
        })
        .await
    }

    pub async fn execute_secure_draw(&self, prize_id: &str) -> DbResult<DrawRecordData> {
        let mut list = self.execute_multi_draw(prize_id, 1).await?;
        list.pop()
            .ok_or_else(|| DbError::Internal("Failed to execute draw".to_string()))
    }

    pub async fn confirm_winner(&self, draw_id: &str) -> DbResult<bool> {
        let lookup_prize: Option<String> =
            sqlx::query_scalar("SELECT prize_id FROM draws WHERE id = ?")
                .bind(draw_id)
                .fetch_optional(&self.pool)
                .await?;
        let Some(prize_id) = lookup_prize else {
            return Err(DbError::NotFound("Draw record not found".to_string()));
        };

        with_mysql_retry(|| async {
            let mut tx = self.pool.begin().await?;
            let now = now_utc_naive();

            // Canonical lock order: prizes -> draws
            let remaining_qty: i64 = sqlx::query_scalar(
                "SELECT remaining_quantity FROM prizes WHERE id = ? FOR UPDATE",
            )
            .bind(&prize_id)
            .fetch_one(&mut *tx)
            .await?;

            let draw_row = sqlx::query(
                "SELECT draw_status, bib_number_snapshot, participant_name_snapshot
                 FROM draws WHERE id = ? FOR UPDATE",
            )
            .bind(draw_id)
            .fetch_one(&mut *tx)
            .await?;

            let curr_status: String = draw_row.try_get(0)?;
            let bib: String = draw_row.try_get(1)?;
            let name: String = draw_row.try_get(2)?;

            if curr_status != "pending_confirmation" {
                tx.commit().await?;
                return Ok(false);
            }

            if remaining_qty <= 0 {
                return Err(DbError::Validation(
                    "Cannot confirm winner: prize has 0 remaining stock".to_string(),
                ));
            }

            let res = sqlx::query(
                "UPDATE draws
                 SET draw_status = 'confirmed', call_status = 'confirmed', confirmed_at = ?, updated_at = ?, version = version + 1
                 WHERE id = ? AND draw_status = 'pending_confirmation'",
            )
            .bind(now)
            .bind(now)
            .bind(draw_id)
            .execute(&mut *tx)
            .await?;

            if res.rows_affected() > 0 {
                sqlx::query(
                    "UPDATE prizes
                     SET remaining_quantity = GREATEST(0, remaining_quantity - 1), updated_at = ?, version = version + 1
                     WHERE id = ?",
                )
                .bind(now)
                .bind(&prize_id)
                .execute(&mut *tx)
                .await?;

                let log_id = Uuid::new_v4().to_string();
                let details = format!(
                    "Confirmed winner Bib {} ({}) for Draw ID {}",
                    bib, name, draw_id
                );
                let _ = sqlx::query(
                    "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, result, created_at)
                     VALUES (?, 'CONFIRM_WINNER', 'draw', ?, ?, 'success', ?)",
                )
                .bind(&log_id)
                .bind(draw_id)
                .bind(&details)
                .bind(now)
                .execute(&mut *tx)
                .await;
            }

            tx.commit().await?;
            Ok(res.rows_affected() > 0)
        })
        .await
    }

    pub async fn invalidate_winner(&self, draw_id: &str, reason: &str) -> DbResult<bool> {
        let lookup_prize: Option<String> =
            sqlx::query_scalar("SELECT prize_id FROM draws WHERE id = ?")
                .bind(draw_id)
                .fetch_optional(&self.pool)
                .await?;
        let Some(prize_id) = lookup_prize else {
            return Err(DbError::NotFound("Draw record not found".to_string()));
        };

        with_mysql_retry(|| async {
            let mut tx = self.pool.begin().await?;
            let now = now_utc_naive();

            // Canonical lock order: prizes -> draws
            let _ = sqlx::query("SELECT id FROM prizes WHERE id = ? FOR UPDATE")
                .bind(&prize_id)
                .fetch_one(&mut *tx)
                .await?;

            let draw_row = sqlx::query(
                "SELECT bib_number_snapshot, participant_name_snapshot, draw_status
                 FROM draws WHERE id = ? FOR UPDATE",
            )
            .bind(draw_id)
            .fetch_one(&mut *tx)
            .await?;
            let bib: String = draw_row.try_get(0)?;
            let name: String = draw_row.try_get(1)?;

            let res = sqlx::query(
                "UPDATE draws SET draw_status = 'invalidated', invalidation_reason = ?, version = version + 1, updated_at = ?
                 WHERE id = ?",
            )
            .bind(reason)
            .bind(now)
            .bind(draw_id)
            .execute(&mut *tx)
            .await?;

            if res.rows_affected() > 0 {
                let log_id = Uuid::new_v4().to_string();
                let details = format!(
                    "Invalidated winner Bib {} ({}) - Reason: {}",
                    bib, name, reason
                );
                let _ = sqlx::query(
                    "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, result, created_at)
                     VALUES (?, 'INVALIDATE_WINNER', 'draw', ?, ?, 'success', ?)",
                )
                .bind(&log_id)
                .bind(draw_id)
                .bind(&details)
                .bind(now)
                .execute(&mut *tx)
                .await;
            }

            tx.commit().await?;
            Ok(res.rows_affected() > 0)
        })
        .await
    }

    pub async fn get_draw_history(&self) -> DbResult<Vec<DrawRecordData>> {
        let rows = sqlx::query(
            "SELECT d.id, d.prize_id, COALESCE(NULLIF(d.prize_name_snapshot, ''), p.name), COALESCE(NULLIF(d.prize_tier_snapshot, ''), p.prize_tier), d.participant_id, d.bib_number_snapshot,
                    d.participant_name_snapshot, d.category_snapshot, d.candidate_pool_size,
                    d.draw_status, d.invalidation_reason, d.drawn_at, d.confirmed_at,
                    COALESCE(d.call_status, 'pending_call'), d.call_notes, d.skip_reason, d.called_at,
                    COALESCE(d.receipt_status, 'pending'), d.receipt_id, d.draw_batch_id, d.batch_index, d.batch_total
             FROM draws d
             JOIN prizes p ON d.prize_id = p.id
             ORDER BY d.drawn_at DESC",
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for row in rows {
            list.push(Self::map_draw_row(&row)?);
        }
        Ok(list)
    }

    pub(crate) fn map_draw_row(row: &sqlx::mysql::MySqlRow) -> DbResult<DrawRecordData> {
        Ok(DrawRecordData {
            id: row.try_get(0)?,
            prize_id: row.try_get(1)?,
            prize_name: row.try_get(2)?,
            prize_tier: row.try_get(3)?,
            participant_id: row.try_get(4)?,
            bib_number_snapshot: row.try_get(5)?,
            participant_name_snapshot: row.try_get(6)?,
            category_snapshot: row.try_get(7)?,
            candidate_pool_size: row.try_get(8)?,
            draw_status: row.try_get(9)?,
            invalidation_reason: row.try_get(10)?,
            drawn_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(11)?),
            confirmed_at: opt_naive_to_rfc3339(row.try_get::<Option<NaiveDateTime>, _>(12)?),
            call_status: row.try_get(13)?,
            call_notes: row.try_get(14)?,
            skip_reason: row.try_get(15)?,
            called_at: opt_naive_to_rfc3339(row.try_get::<Option<NaiveDateTime>, _>(16)?),
            receipt_status: row.try_get(17)?,
            receipt_id: row.try_get(18)?,
            draw_batch_id: row.try_get(19)?,
            batch_index: row.try_get(20)?,
            batch_total: row.try_get(21)?,
        })
    }

    pub async fn get_audit_logs(&self, limit: usize) -> DbResult<Vec<AuditLogRecord>> {
        let rows = sqlx::query(
            "SELECT id, action, entity_type, entity_id, details, actor_username, actor_role, client_ip, previous_value, new_value, COALESCE(result, 'success'), created_at
             FROM audit_logs ORDER BY created_at DESC LIMIT ?",
        )
        .bind(limit as i64)
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for row in rows {
            list.push(AuditLogRecord {
                id: row.try_get(0)?,
                action: row.try_get(1)?,
                entity_type: row.try_get(2)?,
                entity_id: row.try_get(3)?,
                details: row.try_get(4)?,
                actor_username: row.try_get(5)?,
                actor_role: row.try_get(6)?,
                client_ip: row.try_get(7)?,
                previous_value: row.try_get(8)?,
                new_value: row.try_get(9)?,
                result: row.try_get(10)?,
                created_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(11)?),
            });
        }
        Ok(list)
    }

    pub async fn get_settings(&self) -> DbResult<DrawSettingsRecord> {
        let row = sqlx::query(
            "SELECT id, event_name, event_subtitle, event_logo_url, allow_multiple_wins,
                    animation_duration_seconds, countdown_seconds, accent_color, sound_enabled,
                    bgm_volume, sfx_volume, animation_config_json
             FROM draw_settings WHERE id = 'default'",
        )
        .fetch_one(&self.pool)
        .await?;

        Ok(DrawSettingsRecord {
            id: row.try_get(0)?,
            event_name: row.try_get(1)?,
            event_subtitle: row.try_get(2)?,
            event_logo_url: row.try_get(3)?,
            allow_multiple_wins: row.try_get(4)?,
            animation_duration_seconds: row.try_get(5)?,
            countdown_seconds: row.try_get(6)?,
            accent_color: row.try_get(7)?,
            sound_enabled: row.try_get(8)?,
            bgm_volume: row.try_get(9)?,
            sfx_volume: row.try_get(10)?,
            animation_config_json: row.try_get(11)?,
        })
    }

    pub async fn update_settings(&self, settings: DrawSettingsRecord) -> DbResult<bool> {
        let res = sqlx::query(
            "UPDATE draw_settings
             SET event_name = ?, event_subtitle = ?, event_logo_url = ?, allow_multiple_wins = ?,
                 animation_duration_seconds = ?, countdown_seconds = ?, accent_color = ?,
                 sound_enabled = ?, bgm_volume = ?, sfx_volume = ?, animation_config_json = ?
             WHERE id = 'default'",
        )
        .bind(&settings.event_name)
        .bind(&settings.event_subtitle)
        .bind(&settings.event_logo_url)
        .bind(settings.allow_multiple_wins)
        .bind(settings.animation_duration_seconds)
        .bind(settings.countdown_seconds)
        .bind(&settings.accent_color)
        .bind(settings.sound_enabled)
        .bind(settings.bgm_volume)
        .bind(settings.sfx_volume)
        .bind(&settings.animation_config_json)
        .execute(&self.pool)
        .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn update_winner_call_status(
        &self,
        draw_id: &str,
        status: &str,
        notes: Option<String>,
        skip_reason: Option<String>,
    ) -> DbResult<bool> {
        let lookup_prize: Option<String> =
            sqlx::query_scalar("SELECT prize_id FROM draws WHERE id = ?")
                .bind(draw_id)
                .fetch_optional(&self.pool)
                .await?;
        let Some(prize_id) = lookup_prize else {
            return Err(DbError::NotFound("Draw record not found".to_string()));
        };

        with_mysql_retry(|| async {
            let mut tx = self.pool.begin().await?;
            let now = now_utc_naive();

            // Canonical lock order: prizes -> draws
            let prize_rem: i64 = sqlx::query_scalar(
                "SELECT remaining_quantity FROM prizes WHERE id = ? FOR UPDATE",
            )
            .bind(&prize_id)
            .fetch_one(&mut *tx)
            .await?;

            let draw_row = sqlx::query(
                "SELECT prize_id, bib_number_snapshot, participant_name_snapshot, draw_status, COALESCE(call_status, 'pending_call')
                 FROM draws WHERE id = ? FOR UPDATE",
            )
            .bind(draw_id)
            .fetch_one(&mut *tx)
            .await?;

            let _row_prize_id: String = draw_row.try_get(0)?;
            let bib: String = draw_row.try_get(1)?;
            let name: String = draw_row.try_get(2)?;
            let curr_draw_status: String = draw_row.try_get(3)?;
            let curr_call_status: String = draw_row.try_get(4)?;

            if status == "confirmed"
                && ((curr_draw_status == "pending_confirmation")
                    || (curr_call_status == "skipped" && curr_draw_status == "confirmed"))
                && prize_rem <= 0
            {
                return Err(DbError::Validation(
                    "Cannot confirm winner: prize has 0 remaining stock".to_string(),
                ));
            }

            let called_at_update = if status == "called" { Some(now) } else { None };
            let res = if curr_draw_status == "pending_confirmation"
                && (status == "confirmed" || status == "skipped")
            {
                sqlx::query(
                    "UPDATE draws
                     SET draw_status = 'confirmed', call_status = ?, call_notes = ?, skip_reason = ?, confirmed_at = ?, version = version + 1, updated_at = ?
                     WHERE id = ?",
                )
                .bind(status)
                .bind(notes.as_deref())
                .bind(skip_reason.as_deref())
                .bind(now)
                .bind(now)
                .bind(draw_id)
                .execute(&mut *tx)
                .await?
            } else if let Some(c_at) = called_at_update {
                sqlx::query(
                    "UPDATE draws SET call_status = ?, call_notes = ?, skip_reason = ?, called_at = ?, version = version + 1, updated_at = ?
                     WHERE id = ?",
                )
                .bind(status)
                .bind(notes.as_deref())
                .bind(skip_reason.as_deref())
                .bind(c_at)
                .bind(now)
                .bind(draw_id)
                .execute(&mut *tx)
                .await?
            } else {
                sqlx::query(
                    "UPDATE draws SET call_status = ?, call_notes = ?, skip_reason = ?, version = version + 1, updated_at = ?
                     WHERE id = ?",
                )
                .bind(status)
                .bind(notes.as_deref())
                .bind(skip_reason.as_deref())
                .bind(now)
                .bind(draw_id)
                .execute(&mut *tx)
                .await?
            };

            if res.rows_affected() > 0 {
                if status == "skipped" && curr_call_status != "skipped" {
                    if curr_draw_status == "confirmed" {
                        sqlx::query(
                            "UPDATE prizes SET remaining_quantity = LEAST(quantity, remaining_quantity + 1), updated_at = ?, version = version + 1 WHERE id = ?",
                        )
                        .bind(now)
                        .bind(&prize_id)
                        .execute(&mut *tx)
                        .await?;
                    }
                } else if status == "confirmed"
                    && (curr_draw_status == "pending_confirmation"
                        || (curr_draw_status == "confirmed" && curr_call_status == "skipped"))
                {
                    sqlx::query(
                        "UPDATE prizes SET remaining_quantity = GREATEST(0, remaining_quantity - 1), updated_at = ?, version = version + 1 WHERE id = ?",
                    )
                    .bind(now)
                    .bind(&prize_id)
                    .execute(&mut *tx)
                    .await?;
                }

                let log_id = Uuid::new_v4().to_string();
                let details = format!(
                    "Winner Call Status updated to '{}' for Bib {} ({}) - Reason/Notes: {}",
                    status,
                    bib,
                    name,
                    skip_reason
                        .as_deref()
                        .or(notes.as_deref())
                        .unwrap_or("N/A")
                );
                let _ = sqlx::query(
                    "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, result, created_at)
                     VALUES (?, 'UPDATE_CALL_STATUS', 'draw', ?, ?, 'success', ?)",
                )
                .bind(&log_id)
                .bind(draw_id)
                .bind(&details)
                .bind(now)
                .execute(&mut *tx)
                .await;
            }

            tx.commit().await?;
            Ok(res.rows_affected() > 0)
        })
        .await
    }

    pub async fn get_receipts(&self) -> DbResult<Vec<PrizeReceiptRecord>> {
        let rows = sqlx::query(
            "SELECT id, receipt_number, draw_id, event_name, participant_name, bib_number,
                    prize_name, prize_category, recipient_id_card, handover_date, recipient_signature,
                    authorized_staff, authorized_staff_signature, status, notes, created_at, updated_at
             FROM prize_receipts
             ORDER BY created_at DESC",
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for row in rows {
            list.push(Self::map_receipt_row(&row)?);
        }
        Ok(list)
    }

    pub(crate) fn map_receipt_row(row: &sqlx::mysql::MySqlRow) -> DbResult<PrizeReceiptRecord> {
        Ok(PrizeReceiptRecord {
            id: row.try_get(0)?,
            receipt_number: row.try_get(1)?,
            draw_id: row.try_get(2)?,
            event_name: row.try_get(3)?,
            participant_name: row.try_get(4)?,
            bib_number: row.try_get(5)?,
            prize_name: row.try_get(6)?,
            prize_category: row.try_get(7)?,
            recipient_id_card: row.try_get(8)?,
            handover_date: row.try_get(9)?,
            recipient_signature: row.try_get(10)?,
            authorized_staff: row.try_get(11)?,
            authorized_staff_signature: row.try_get(12)?,
            status: row.try_get(13)?,
            notes: row.try_get(14)?,
            created_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(15)?),
            updated_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(16)?),
        })
    }

    pub async fn create_receipt(&self, input: PrizeReceiptInput) -> DbResult<PrizeReceiptRecord> {
        with_mysql_retry(|| async {
            let mut tx = self.pool.begin().await?;
            let now_dt = Utc::now();
            let now = now_dt.naive_utc();
            let now_str = now_dt.to_rfc3339();

            // Canonical lock order: draws -> prize_receipts -> receipt_sequences
            let draw_row = sqlx::query(
                "SELECT d.bib_number_snapshot, d.participant_name_snapshot, d.category_snapshot,
                        COALESCE(NULLIF(d.prize_name_snapshot, ''), p.name),
                        d.draw_status, COALESCE(d.call_status, 'pending_call')
                 FROM draws d JOIN prizes p ON d.prize_id = p.id
                 WHERE d.id = ? FOR UPDATE",
            )
            .bind(&input.draw_id)
            .fetch_optional(&mut *tx)
            .await?;

            let draw_row = match draw_row {
                Some(r) => r,
                None => return Err(DbError::NotFound("Draw not found".to_string())),
            };

            let bib: String = draw_row.try_get(0)?;
            let name: String = draw_row.try_get(1)?;
            let cat: String = draw_row.try_get(2)?;
            let prize_name: String = draw_row.try_get(3)?;
            let draw_status: String = draw_row.try_get(4)?;
            let call_status: String = draw_row.try_get(5)?;

            if draw_status != "confirmed" {
                return Err(DbError::Validation(
                    "Cannot generate prize receipt for an unconfirmed or invalidated draw"
                        .to_string(),
                ));
            }
            if call_status == "skipped" {
                return Err(DbError::Validation(
                    "Cannot generate prize receipt for a skipped winner".to_string(),
                ));
            }

            let existing_count: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM prize_receipts WHERE draw_id = ? FOR UPDATE",
            )
            .bind(&input.draw_id)
            .fetch_one(&mut *tx)
            .await
            .unwrap_or(0);
            if existing_count > 0 {
                return Err(DbError::Conflict(
                    "A prize receipt has already been created for this draw award".to_string(),
                ));
            }

            let event_title: String = sqlx::query_scalar(
                "SELECT event_name FROM draw_settings WHERE id = 'default'",
            )
            .fetch_optional(&mut *tx)
            .await?
            .unwrap_or_else(|| "BCA x CitraLand Marathon 2026".to_string());

            // Atomic gap-free receipt number allocation via receipt_sequences row lock
            let seq_key = format!("REC-{}", now_dt.year());
            sqlx::query(
                "INSERT IGNORE INTO receipt_sequences (seq_key, next_val, updated_at) VALUES (?, 0, ?)",
            )
            .bind(&seq_key)
            .bind(now)
            .execute(&mut *tx)
            .await?;

            let curr_seq: u64 = sqlx::query_scalar(
                "SELECT next_val FROM receipt_sequences WHERE seq_key = ? FOR UPDATE",
            )
            .bind(&seq_key)
            .fetch_one(&mut *tx)
            .await?;
            let max_existing: u64 = sqlx::query_scalar::<_, i64>(
                "SELECT COUNT(*) FROM prize_receipts FOR UPDATE",
            )
            .fetch_one(&mut *tx)
            .await
            .unwrap_or(0) as u64;
            let next_seq = std::cmp::max(curr_seq, max_existing) + 1;

            sqlx::query("UPDATE receipt_sequences SET next_val = ?, updated_at = ? WHERE seq_key = ?")
                .bind(next_seq)
                .bind(now)
                .bind(&seq_key)
                .execute(&mut *tx)
                .await?;

            let receipt_number = format!("{}-{:04}", seq_key, next_seq);
            let id = Uuid::new_v4().to_string();
            let handover_date = input
                .handover_date
                .clone()
                .unwrap_or_else(|| now_str.clone());
            let status = input.status.clone().unwrap_or_else(|| "issued".to_string());

            let final_event_name = input.event_name.clone().unwrap_or(event_title);
            let final_participant = input.participant_name.clone().unwrap_or(name);
            let final_bib = input.bib_number.clone().unwrap_or(bib);
            let final_prize_name = input.prize_name.clone().unwrap_or(prize_name);
            let final_category = input.prize_category.clone().unwrap_or(cat);

            sqlx::query(
                "INSERT INTO prize_receipts (id, receipt_number, draw_id, event_name, participant_name, bib_number, prize_name, prize_category, recipient_id_card, handover_date, recipient_signature, authorized_staff, authorized_staff_signature, status, notes, version, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
            )
            .bind(&id)
            .bind(&receipt_number)
            .bind(&input.draw_id)
            .bind(&final_event_name)
            .bind(&final_participant)
            .bind(&final_bib)
            .bind(&final_prize_name)
            .bind(&final_category)
            .bind(&input.recipient_id_card)
            .bind(&handover_date)
            .bind(&input.recipient_signature)
            .bind(&input.authorized_staff)
            .bind(&input.authorized_staff_signature)
            .bind(&status)
            .bind(&input.notes)
            .bind(now)
            .bind(now)
            .execute(&mut *tx)
            .await?;

            sqlx::query(
                "UPDATE draws SET receipt_status = ?, receipt_id = ?, version = version + 1, updated_at = ? WHERE id = ?",
            )
            .bind(&status)
            .bind(&id)
            .bind(now)
            .bind(&input.draw_id)
            .execute(&mut *tx)
            .await?;

            let log_id = Uuid::new_v4().to_string();
            let details = format!(
                "Generated Prize Receipt {} for Bib {} ({}) - Prize: {}",
                receipt_number, final_bib, final_participant, final_prize_name
            );
            let _ = sqlx::query(
                "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, result, created_at)
                 VALUES (?, 'CREATE_RECEIPT', 'receipt', ?, ?, 'success', ?)",
            )
            .bind(&log_id)
            .bind(&id)
            .bind(&details)
            .bind(now)
            .execute(&mut *tx)
            .await;

            tx.commit().await?;

            Ok(PrizeReceiptRecord {
                id,
                receipt_number,
                draw_id: input.draw_id.clone(),
                event_name: final_event_name,
                participant_name: final_participant,
                bib_number: final_bib,
                prize_name: final_prize_name,
                prize_category: final_category,
                recipient_id_card: input.recipient_id_card.clone(),
                handover_date,
                recipient_signature: input.recipient_signature.clone(),
                authorized_staff: input.authorized_staff.clone(),
                authorized_staff_signature: input.authorized_staff_signature.clone(),
                status,
                notes: input.notes.clone(),
                created_at: now_str.clone(),
                updated_at: now_str,
            })
        })
        .await
    }

    pub async fn update_receipt(
        &self,
        id: &str,
        status: &str,
        notes: Option<String>,
        recipient_signature: Option<String>,
        authorized_staff_signature: Option<String>,
        authorized_staff: Option<String>,
        participant_name: Option<String>,
        recipient_id_card: Option<String>,
        handover_date: Option<String>,
    ) -> DbResult<bool> {
        let mut tx = self.pool.begin().await?;
        let now = now_utc_naive();

        let rec_row = sqlx::query(
            "SELECT draw_id, receipt_number FROM prize_receipts WHERE id = ? FOR UPDATE",
        )
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?;
        let Some(rec_row) = rec_row else {
            return Ok(false);
        };
        let draw_id: String = rec_row.try_get(0)?;
        let receipt_number: String = rec_row.try_get(1)?;

        let normalized_staff = authorized_staff
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| {
                authorized_staff_signature
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
            });
        let normalized_participant = participant_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let normalized_handover = handover_date
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        let res = sqlx::query(
            "UPDATE prize_receipts
             SET status = ?,
                 notes = COALESCE(?, notes),
                 recipient_signature = COALESCE(?, recipient_signature),
                 authorized_staff = COALESCE(?, authorized_staff),
                 authorized_staff_signature = COALESCE(?, authorized_staff_signature),
                 participant_name = COALESCE(?, participant_name),
                 recipient_id_card = COALESCE(?, recipient_id_card),
                 handover_date = COALESCE(?, handover_date),
                 version = version + 1,
                 updated_at = ?
             WHERE id = ?",
        )
        .bind(status)
        .bind(notes.as_deref())
        .bind(recipient_signature.as_deref())
        .bind(normalized_staff.as_deref())
        .bind(authorized_staff_signature.as_deref().or(normalized_staff.as_deref()))
        .bind(normalized_participant.as_deref())
        .bind(recipient_id_card.as_deref())
        .bind(normalized_handover.as_deref())
        .bind(now)
        .bind(id)
        .execute(&mut *tx)
        .await?;

        if res.rows_affected() > 0 {
            sqlx::query(
                "UPDATE draws SET receipt_status = ?, version = version + 1, updated_at = ? WHERE id = ?",
            )
            .bind(status)
            .bind(now)
            .bind(&draw_id)
            .execute(&mut *tx)
            .await?;

            let log_id = Uuid::new_v4().to_string();
            let details = format!(
                "Updated Prize Receipt {} status to '{}'",
                receipt_number, status
            );
            let _ = sqlx::query(
                "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, result, created_at)
                 VALUES (?, 'UPDATE_RECEIPT', 'receipt', ?, ?, 'success', ?)",
            )
            .bind(&log_id)
            .bind(id)
            .bind(&details)
            .bind(now)
            .execute(&mut *tx)
            .await;
        }

        tx.commit().await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn auth_login(&self, username: &str, password: &str) -> DbResult<UserRecord> {
        let clean_username = username.trim();
        let row = sqlx::query(
            "SELECT id, username, password_hash, salt, full_name, role, is_active,
                    COALESCE(must_change_password, 0), COALESCE(password_status, 'set'),
                    password_changed_at, COALESCE(token_version, 1),
                    created_at, updated_at, last_login_at
             FROM users WHERE username = ?",
        )
        .bind(clean_username)
        .fetch_optional(&self.pool)
        .await?;

        let Some(row) = row else {
            return Err(DbError::Validation(
                "Invalid username or password".to_string(),
            ));
        };

        let mut user = UserRecord {
            id: row.try_get(0)?,
            username: row.try_get(1)?,
            password_hash: String::new(),
            salt: String::new(),
            full_name: row.try_get(4)?,
            role: row.try_get(5)?,
            is_active: row.try_get(6)?,
            must_change_password: row.try_get(7)?,
            password_status: row.try_get(8)?,
            password_changed_at: opt_naive_to_rfc3339(row.try_get::<Option<NaiveDateTime>, _>(9)?),
            token_version: row.try_get(10)?,
            created_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(11)?),
            updated_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(12)?),
            last_login_at: opt_naive_to_rfc3339(row.try_get::<Option<NaiveDateTime>, _>(13)?),
        };
        let stored_hash: String = row.try_get(2)?;
        let salt: String = row.try_get(3)?;

        let (password_ok, needs_rehash) =
            verify_password_any_async(password.to_string(), stored_hash, salt).await?;
        if !password_ok {
            return Err(DbError::Validation(
                "Invalid username or password".to_string(),
            ));
        }
        if !user.is_active {
            return Err(DbError::Validation(
                "This account is currently deactivated. Contact your administrator.".to_string(),
            ));
        }

        let now = now_utc_naive();
        if needs_rehash {
            if let Ok(new_argon) = hash_password_argon2id_async(password.to_string()).await {
                let _ = sqlx::query(
                    "UPDATE users SET password_hash = ?, salt = 'argon2id', last_login_at = ?, updated_at = ? WHERE id = ?",
                )
                .bind(&new_argon)
                .bind(now)
                .bind(now)
                .bind(&user.id)
                .execute(&self.pool)
                .await;
            }
        } else {
            let _ = sqlx::query("UPDATE users SET last_login_at = ? WHERE id = ?")
                .bind(now)
                .bind(&user.id)
                .execute(&self.pool)
                .await;
        }
        user.last_login_at = Some(naive_to_rfc3339(now));
        Ok(user)
    }

    pub async fn get_users(&self) -> DbResult<Vec<UserRecord>> {
        let rows = sqlx::query(
            "SELECT id, username, full_name, role, is_active,
                    COALESCE(must_change_password, 0), COALESCE(password_status, 'set'),
                    password_changed_at, COALESCE(token_version, 1),
                    created_at, updated_at, last_login_at
             FROM users ORDER BY created_at ASC",
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for row in rows {
            list.push(UserRecord {
                id: row.try_get(0)?,
                username: row.try_get(1)?,
                password_hash: String::new(),
                salt: String::new(),
                full_name: row.try_get(2)?,
                role: row.try_get(3)?,
                is_active: row.try_get(4)?,
                must_change_password: row.try_get(5)?,
                password_status: row.try_get(6)?,
                password_changed_at: opt_naive_to_rfc3339(
                    row.try_get::<Option<NaiveDateTime>, _>(7)?,
                ),
                token_version: row.try_get(8)?,
                created_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(9)?),
                updated_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(10)?),
                last_login_at: opt_naive_to_rfc3339(row.try_get::<Option<NaiveDateTime>, _>(11)?),
            });
        }
        Ok(list)
    }

    pub async fn create_user(&self, input: UserInput) -> DbResult<UserRecord> {
        let username_clean = input.username.trim().to_string();
        if username_clean.is_empty() {
            return Err(DbError::Validation("Username cannot be empty".to_string()));
        }
        let role_clean = input.role.trim().to_string();
        if !is_valid_role(&role_clean) {
            return Err(DbError::Validation(format!(
                "Unsupported role '{}'",
                role_clean
            )));
        }
        let pass = input
            .password
            .as_deref()
            .map(|p| p.trim())
            .filter(|p| !p.is_empty())
            .ok_or_else(|| DbError::Validation("Password is required".to_string()))?;
        if pass.len() < 8 {
            return Err(DbError::Validation(
                "Password must be at least 8 characters".to_string(),
            ));
        }

        let id = Uuid::new_v4().to_string();
        let hash = hash_password_argon2id_async(pass.to_string()).await?;
        let now = now_utc_naive();
        let now_str = naive_to_rfc3339(now);
        let active = input.is_active.unwrap_or(true);
        let must_change = input.must_change_password.unwrap_or(false);
        let pwd_status = if must_change { "temporary" } else { "set" };

        sqlx::query(
            "INSERT INTO users (id, username, password_hash, salt, full_name, role, is_active, token_version, must_change_password, password_status, password_changed_at, created_at, updated_at)
             VALUES (?, ?, ?, 'argon2id', ?, ?, ?, 1, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(&username_clean)
        .bind(&hash)
        .bind(input.full_name.trim())
        .bind(&role_clean)
        .bind(active)
        .bind(must_change)
        .bind(pwd_status)
        .bind(now)
        .bind(now)
        .bind(now)
        .execute(&self.pool)
        .await
        .map_err(|e| {
            let de = DbError::from_sqlx(e);
            if matches!(de, DbError::Conflict(_)) {
                DbError::Conflict(format!("Username '{}' is already taken", username_clean))
            } else {
                de
            }
        })?;

        Ok(UserRecord {
            id,
            username: username_clean,
            password_hash: String::new(),
            salt: String::new(),
            full_name: input.full_name.trim().to_string(),
            role: role_clean,
            is_active: active,
            must_change_password: must_change,
            password_status: pwd_status.to_string(),
            password_changed_at: Some(now_str.clone()),
            token_version: 1,
            created_at: now_str.clone(),
            updated_at: now_str,
            last_login_at: None,
        })
    }

    pub async fn update_user(&self, id: &str, input: UserInput) -> DbResult<bool> {
        let now = now_utc_naive();
        let role_clean = input.role.trim().to_string();
        if !is_valid_role(&role_clean) {
            return Err(DbError::Validation(format!(
                "Unsupported role '{}'",
                role_clean
            )));
        }
        let active = input.is_active.unwrap_or(true);
        let username_clean = input.username.trim().to_string();
        if username_clean.is_empty() {
            return Err(DbError::Validation("Username cannot be empty".to_string()));
        }

        if let Some(ref pass) = input.password {
            let trimmed = pass.trim();
            if !trimmed.is_empty() {
                if trimmed.len() < 8 {
                    return Err(DbError::Validation(
                        "Password must be at least 8 characters".to_string(),
                    ));
                }
                let hash = hash_password_argon2id_async(trimmed.to_string()).await?;
                let must_change = input.must_change_password.unwrap_or(false);
                let pwd_status = if must_change { "temporary" } else { "set" };
                let res = sqlx::query(
                    "UPDATE users
                     SET username = ?, full_name = ?, role = ?, is_active = ?, password_hash = ?, salt = 'argon2id',
                         must_change_password = ?, password_status = ?, password_changed_at = ?,
                         token_version = token_version + 1, updated_at = ?
                     WHERE id = ?",
                )
                .bind(&username_clean)
                .bind(input.full_name.trim())
                .bind(&role_clean)
                .bind(active)
                .bind(&hash)
                .bind(must_change)
                .bind(pwd_status)
                .bind(now)
                .bind(now)
                .bind(id)
                .execute(&self.pool)
                .await
                .map_err(|e| {
                    let de = DbError::from_sqlx(e);
                    if matches!(de, DbError::Conflict(_)) {
                        DbError::Conflict(format!("Username '{}' is already taken", username_clean))
                    } else {
                        de
                    }
                })?;
                return Ok(res.rows_affected() > 0);
            }
        }

        let res = sqlx::query(
            "UPDATE users
             SET username = ?, full_name = ?, role = ?, is_active = ?,
                 token_version = CASE WHEN ? = 0 THEN token_version + 1 ELSE token_version END,
                 updated_at = ?
             WHERE id = ?",
        )
        .bind(&username_clean)
        .bind(input.full_name.trim())
        .bind(&role_clean)
        .bind(active)
        .bind(if active { 1i64 } else { 0i64 })
        .bind(now)
        .bind(id)
        .execute(&self.pool)
        .await
        .map_err(|e| {
            let de = DbError::from_sqlx(e);
            if matches!(de, DbError::Conflict(_)) {
                DbError::Conflict(format!("Username '{}' is already taken", username_clean))
            } else {
                de
            }
        })?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn delete_user(&self, id: &str) -> DbResult<bool> {
        let res = sqlx::query("DELETE FROM users WHERE id = ?")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn get_user_by_id(&self, id: &str) -> DbResult<Option<UserRecord>> {
        let row = sqlx::query(
            "SELECT id, username, full_name, role, is_active,
                    COALESCE(must_change_password, 0), COALESCE(password_status, 'set'),
                    password_changed_at, COALESCE(token_version, 1),
                    created_at, updated_at, last_login_at
             FROM users WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;

        Ok(match row {
            Some(row) => Some(UserRecord {
                id: row.try_get(0)?,
                username: row.try_get(1)?,
                password_hash: String::new(),
                salt: String::new(),
                full_name: row.try_get(2)?,
                role: row.try_get(3)?,
                is_active: row.try_get(4)?,
                must_change_password: row.try_get(5)?,
                password_status: row.try_get(6)?,
                password_changed_at: opt_naive_to_rfc3339(
                    row.try_get::<Option<NaiveDateTime>, _>(7)?,
                ),
                token_version: row.try_get(8)?,
                created_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(9)?),
                updated_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(10)?),
                last_login_at: opt_naive_to_rfc3339(row.try_get::<Option<NaiveDateTime>, _>(11)?),
            }),
            None => None,
        })
    }

    pub async fn record_audit_log_full(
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
        let id = Uuid::new_v4().to_string();
        let now = now_utc_naive();
        sqlx::query(
            "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, actor_username, actor_role, client_ip, previous_value, new_value, result, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(action)
        .bind(entity_type)
        .bind(entity_id)
        .bind(details)
        .bind(actor.username.as_deref())
        .bind(actor.role.as_deref())
        .bind(actor.client_ip.as_deref())
        .bind(previous_value)
        .bind(new_value)
        .bind(result)
        .bind(now)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn record_audit_log(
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
        .await
    }

    pub async fn get_prize_by_id(&self, prize_id: &str) -> DbResult<Option<PrizeRecord>> {
        let row = sqlx::query(
            "SELECT id, name, description, image_path, prize_tier, quantity, remaining_quantity, display_order, animation_style, COALESCE(status, 'active'), created_at, updated_at, image_settings_json
             FROM prizes WHERE id = ?",
        )
        .bind(prize_id)
        .fetch_optional(&self.pool)
        .await?;

        Ok(match row {
            Some(row) => Some(PrizeRecord {
                id: row.try_get(0)?,
                name: row.try_get(1)?,
                description: row.try_get(2)?,
                image_path: row.try_get(3)?,
                prize_tier: row.try_get(4)?,
                quantity: row.try_get(5)?,
                remaining_quantity: row.try_get(6)?,
                display_order: row.try_get(7)?,
                animation_style: row.try_get(8)?,
                status: row.try_get(9)?,
                created_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(10)?),
                updated_at: opt_naive_to_rfc3339(row.try_get::<Option<NaiveDateTime>, _>(11)?),
                image_settings_json: row.try_get(12)?,
            }),
            None => None,
        })
    }

    pub async fn get_draw_by_id(&self, draw_id: &str) -> DbResult<Option<DrawRecordData>> {
        let row = sqlx::query(
            "SELECT d.id, d.prize_id, COALESCE(NULLIF(d.prize_name_snapshot, ''), p.name), COALESCE(NULLIF(d.prize_tier_snapshot, ''), p.prize_tier), d.participant_id, d.bib_number_snapshot,
                    d.participant_name_snapshot, d.category_snapshot, d.candidate_pool_size,
                    d.draw_status, d.invalidation_reason, d.drawn_at, d.confirmed_at,
                    COALESCE(d.call_status, 'pending_call'), d.call_notes, d.skip_reason, d.called_at,
                    COALESCE(d.receipt_status, 'pending'), d.receipt_id, d.draw_batch_id, d.batch_index, d.batch_total
             FROM draws d
             JOIN prizes p ON d.prize_id = p.id
             WHERE d.id = ?",
        )
        .bind(draw_id)
        .fetch_optional(&self.pool)
        .await?;

        match row {
            Some(r) => Ok(Some(Self::map_draw_row(&r)?)),
            None => Ok(None),
        }
    }

    pub async fn get_receipt_by_id(
        &self,
        receipt_id: &str,
    ) -> DbResult<Option<PrizeReceiptRecord>> {
        let row = sqlx::query(
            "SELECT id, receipt_number, draw_id, event_name, participant_name, bib_number,
                    prize_name, prize_category, recipient_id_card, handover_date, recipient_signature,
                    authorized_staff, authorized_staff_signature, status, notes, created_at, updated_at
             FROM prize_receipts WHERE id = ?",
        )
        .bind(receipt_id)
        .fetch_optional(&self.pool)
        .await?;

        match row {
            Some(r) => Ok(Some(Self::map_receipt_row(&r)?)),
            None => Ok(None),
        }
    }

    pub async fn reorder_prizes(&self, ordered_ids: Vec<String>) -> DbResult<Vec<PrizeRecord>> {
        let mut tx = self.pool.begin().await?;
        let now = now_utc_naive();
        for (idx, pid) in ordered_ids.iter().enumerate() {
            sqlx::query(
                "UPDATE prizes SET display_order = ?, version = version + 1, updated_at = ? WHERE id = ?",
            )
            .bind(idx as i64)
            .bind(now)
            .bind(pid)
            .execute(&mut *tx)
            .await?;
        }
        let log_id = Uuid::new_v4().to_string();
        let _ = sqlx::query(
            "INSERT INTO audit_logs (id, action, entity_type, details, result, created_at)
             VALUES (?, 'REORDER_PRIZES', 'prize', ?, 'success', ?)",
        )
        .bind(&log_id)
        .bind(format!("Reordered {} prizes", ordered_ids.len()))
        .bind(now)
        .execute(&mut *tx)
        .await;
        tx.commit().await?;
        self.get_prizes().await
    }

    pub async fn get_stage_public_data(&self) -> DbResult<StagePublicData> {
        let all_draws = self.get_draw_history().await?;
        let confirmed_winners: Vec<DrawRecordData> = all_draws
            .into_iter()
            .filter(|d| d.draw_status == "confirmed")
            .collect();

        let allow_multiple_wins: bool = sqlx::query_scalar(
            "SELECT allow_multiple_wins FROM draw_settings WHERE id = 'default'",
        )
        .fetch_optional(&self.pool)
        .await?
        .unwrap_or(false);

        let bibs: Vec<String> = if allow_multiple_wins {
            sqlx::query_scalar(
                "SELECT bib_number FROM participants WHERE eligibility_status = 'eligible' ORDER BY bib_number ASC",
            )
            .fetch_all(&self.pool)
            .await?
        } else {
            sqlx::query_scalar(
                "SELECT bib_number FROM participants
                 WHERE eligibility_status = 'eligible'
                   AND id NOT IN (SELECT participant_id FROM draws WHERE draw_status = 'confirmed' OR draw_status = 'pending_confirmation')
                 ORDER BY bib_number ASC",
            )
            .fetch_all(&self.pool)
            .await?
        };

        let eligible_pool_count = bibs.len();
        let sample_bibs: Vec<String> = bibs.into_iter().take(240).collect();

        Ok(StagePublicData {
            confirmed_winners,
            eligible_pool_count,
            sample_bibs,
        })
    }

    pub async fn get_stage_state(&self) -> DbResult<Option<StageStateRecord>> {
        let row = sqlx::query(
            "SELECT payload_json, revision, updated_at FROM stage_state WHERE id = 'current'",
        )
        .fetch_optional(&self.pool)
        .await?;

        Ok(match row {
            Some(r) => Some(StageStateRecord {
                payload_json: r.try_get(0)?,
                revision: r.try_get(1)?,
                updated_at: naive_to_rfc3339(r.try_get::<NaiveDateTime, _>(2)?),
            }),
            None => None,
        })
    }

    pub async fn set_stage_state(&self, payload_json: &str) -> DbResult<StageStateRecord> {
        with_mysql_retry(|| async {
            let mut tx = self.pool.begin().await?;
            let now = now_utc_naive();

            // Atomic upsert incrementing revision in SQL under primary key exclusive lock
            sqlx::query(
                "INSERT INTO stage_state (id, payload_json, revision, updated_at)
                 VALUES ('current', ?, 1, ?)
                 ON DUPLICATE KEY UPDATE
                   payload_json = VALUES(payload_json),
                   revision = stage_state.revision + 1,
                   updated_at = VALUES(updated_at)",
            )
            .bind(payload_json)
            .bind(now)
            .execute(&mut *tx)
            .await?;

            let row =
                sqlx::query("SELECT revision, updated_at FROM stage_state WHERE id = 'current'")
                    .fetch_one(&mut *tx)
                    .await?;
            let revision: i64 = row.try_get(0)?;
            let updated_at = naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(1)?);

            tx.commit().await?;

            Ok(StageStateRecord {
                payload_json: payload_json.to_string(),
                revision,
                updated_at,
            })
        })
        .await
    }

    pub async fn get_idempotency(
        &self,
        key: &str,
        method: &str,
        path: &str,
    ) -> DbResult<Option<(u16, String)>> {
        let row = sqlx::query(
            "SELECT status_code, response_json FROM idempotency_keys WHERE `key` = ? AND method = ? AND path = ?",
        )
        .bind(key)
        .bind(method)
        .bind(path)
        .fetch_optional(&self.pool)
        .await?;

        Ok(match row {
            Some(r) => Some((r.try_get::<u16, _>(0)?, r.try_get::<String, _>(1)?)),
            None => None,
        })
    }

    pub async fn store_idempotency(
        &self,
        key: &str,
        method: &str,
        path: &str,
        actor: Option<&str>,
        status_code: u16,
        response_json: &str,
    ) -> DbResult<()> {
        let now = now_utc_naive();
        sqlx::query(
            "INSERT IGNORE INTO idempotency_keys (`key`, method, path, actor, status_code, response_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(key)
        .bind(method)
        .bind(path)
        .bind(actor)
        .bind(status_code)
        .bind(response_json)
        .bind(now)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn prune_expired_idempotency(&self, older_than_hours: i64) -> DbResult<u64> {
        let cutoff = (Utc::now() - ChronoDuration::hours(older_than_hours.max(1))).naive_utc();
        let res = sqlx::query("DELETE FROM idempotency_keys WHERE created_at < ? LIMIT 500")
            .bind(cutoff)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected())
    }

    pub async fn create_backup(&self, trigger_type: &str) -> DbResult<BackupRecord> {
        let backup_dir = self
            .backup_dir
            .clone()
            .unwrap_or_else(|| self.data_dir.join("backups"));
        std::fs::create_dir_all(&backup_dir).map_err(|e| DbError::Internal(e.to_string()))?;

        let now_utc = Utc::now();
        let stamp = now_utc.format("%Y%m%d_%H%M%S_%3f");
        let file_name = if trigger_type == "pre_migration" {
            format!(
                "pre_migration_mysql_v{}_{}.sql",
                LATEST_SCHEMA_VERSION, stamp
            )
        } else {
            format!("grand_bib_draw_{}_{}.sql", trigger_type, stamp)
        };
        let target_path = backup_dir.join(&file_name);

        let mut sql_dump = String::with_capacity(64 * 1024);
        sql_dump.push_str(&format!(
            "-- BCA x CitraLand Marathon 2026 MySQL Logical Snapshot ({})\n-- Trigger: {} | Timestamp: {}\nSET FOREIGN_KEY_CHECKS = 0;\nSET TIME_ZONE = '+00:00';\n\n",
            self.db_summary.database_name,
            trigger_type,
            now_utc.to_rfc3339()
        ));

        let mut conn = self.pool.acquire().await?;
        sqlx::Executor::execute(
            &mut *conn,
            "SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ",
        )
        .await?;
        sqlx::Executor::execute(&mut *conn, "START TRANSACTION WITH CONSISTENT SNAPSHOT").await?;

        let tables = [
            "_sqlx_migrations",
            "schema_migrations",
            "categories",
            "prize_tiers",
            "draw_settings",
            "users",
            "participants",
            "prizes",
            "draws",
            "prize_receipts",
            "receipt_sequences",
            "user_sessions",
            "stage_state",
            "audit_logs",
            "idempotency_keys",
            "backup_history",
        ];

        for tbl in tables {
            let col_meta: Vec<(String, String)> = sqlx::query_as(
                "SELECT CAST(column_name AS CHAR) AS col, CAST(data_type AS CHAR) AS dtype
                 FROM information_schema.columns
                 WHERE table_schema = DATABASE() AND table_name = ?
                 ORDER BY ordinal_position",
            )
            .bind(tbl)
            .fetch_all(&mut *conn)
            .await?;
            if col_meta.is_empty() {
                continue;
            }

            if let Ok(create_row) = sqlx::query(&format!("SHOW CREATE TABLE `{}`", tbl))
                .fetch_one(&mut *conn)
                .await
            {
                let raw_ddl: String = create_row.try_get(1).unwrap_or_default();
                if !raw_ddl.is_empty() {
                    let idempotent_ddl = if raw_ddl.starts_with("CREATE TABLE IF NOT EXISTS ") {
                        raw_ddl
                    } else {
                        raw_ddl.replacen("CREATE TABLE ", "CREATE TABLE IF NOT EXISTS ", 1)
                    };
                    sql_dump.push_str(&format!("-- Table: {}\n{};\n", tbl, idempotent_ddl));
                }
            } else {
                sql_dump.push_str(&format!("-- Table: {}\n", tbl));
            }

            // Clear any pre-seeded rows on target restore schema so INSERT IGNORE never retains stale defaults
            sql_dump.push_str(&format!("DELETE FROM `{}`;\n", tbl));

            let is_binary_flags: Vec<bool> = col_meta
                .iter()
                .map(|(_, dt)| {
                    matches!(
                        dt.to_ascii_lowercase().as_str(),
                        "binary" | "varbinary" | "blob" | "tinyblob" | "mediumblob" | "longblob"
                    )
                })
                .collect();

            let select_exprs: Vec<String> = col_meta
                .iter()
                .zip(is_binary_flags.iter())
                .map(|((c, _), &is_bin)| {
                    if is_bin {
                        format!("HEX(`{}`) AS `{}`", c, c)
                    } else {
                        format!("CAST(`{}` AS CHAR CHARACTER SET utf8mb4) AS `{}`", c, c)
                    }
                })
                .collect();
            let quoted_cols: Vec<String> =
                col_meta.iter().map(|(c, _)| format!("`{}`", c)).collect();
            let query = format!("SELECT {} FROM `{}`", select_exprs.join(", "), tbl);
            let rows = sqlx::query(&query).fetch_all(&mut *conn).await?;
            if !rows.is_empty() {
                for row in rows {
                    let mut vals = Vec::with_capacity(col_meta.len());
                    for (idx, &is_bin) in is_binary_flags.iter().enumerate() {
                        let v: Option<String> = row.try_get(idx).ok().flatten();
                        if is_bin {
                            match v {
                                Some(hex_str) => vals.push(format!("X'{}'", hex_str)),
                                None => vals.push("NULL".to_string()),
                            }
                        } else {
                            vals.push(sql_literal(v.as_deref()));
                        }
                    }
                    sql_dump.push_str(&format!(
                        "INSERT IGNORE INTO `{}` ({}) VALUES ({});\n",
                        tbl,
                        quoted_cols.join(", "),
                        vals.join(", ")
                    ));
                }
            }
            sql_dump.push('\n');
        }

        let _ = sqlx::Executor::execute(&mut *conn, "COMMIT").await;
        sql_dump.push_str("SET FOREIGN_KEY_CHECKS = 1;\n");
        drop(conn);

        std::fs::write(&target_path, sql_dump.as_bytes())
            .map_err(|e| DbError::Internal(format!("Failed writing backup SQL: {}", e)))?;

        let size_bytes = std::fs::metadata(&target_path)
            .map(|m| m.len() as i64)
            .unwrap_or(0);
        let id = Uuid::new_v4().to_string();
        let created_naive = now_utc.naive_utc();
        let created_at = now_utc.to_rfc3339();
        let path_str = target_path.to_string_lossy().to_string();

        let _ = sqlx::query(
            "INSERT INTO backup_history (id, file_name, file_path, size_bytes, trigger_type, integrity_status, created_at)
             VALUES (?, ?, ?, ?, ?, 'ok', ?)",
        )
        .bind(&id)
        .bind(&file_name)
        .bind(&path_str)
        .bind(size_bytes)
        .bind(trigger_type)
        .bind(created_naive)
        .execute(&self.pool)
        .await;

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
                    if name.ends_with(".sql") && !name.starts_with("pre_migration_") {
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

    pub async fn list_backups(&self) -> DbResult<Vec<BackupRecord>> {
        let rows = sqlx::query(
            "SELECT id, file_name, file_path, size_bytes, trigger_type, integrity_status, created_at
             FROM backup_history ORDER BY created_at DESC LIMIT 50",
        )
        .fetch_all(&self.pool)
        .await?;

        let mut out = Vec::with_capacity(rows.len());
        for row in rows {
            out.push(BackupRecord {
                id: row.try_get(0)?,
                file_name: row.try_get(1)?,
                file_path: row.try_get(2)?,
                size_bytes: row.try_get(3)?,
                trigger_type: row.try_get(4)?,
                integrity_status: row.try_get(5)?,
                created_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(6)?),
            });
        }
        Ok(out)
    }

    pub async fn verify_integrity(&self) -> DbResult<IntegrityReport> {
        let ping_ok = sqlx::query_scalar::<_, i64>("SELECT 1")
            .fetch_one(&self.pool)
            .await
            .is_ok();

        let fk_orphan_draws: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM draws d
             LEFT JOIN prizes p ON d.prize_id = p.id
             LEFT JOIN participants u ON d.participant_id = u.id
             WHERE p.id IS NULL OR u.id IS NULL",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap_or(0);

        let fk_orphan_receipts: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM prize_receipts r LEFT JOIN draws d ON r.draw_id = d.id WHERE d.id IS NULL",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap_or(0);

        let fk_violations = (fk_orphan_draws + fk_orphan_receipts) as usize;
        let schema_version: i64 =
            sqlx::query_scalar("SELECT COALESCE(MAX(version), 0) FROM schema_migrations")
                .fetch_one(&self.pool)
                .await
                .unwrap_or(0);

        let participants_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM participants")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);
        let prizes_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM prizes")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);
        let draws_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM draws")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);
        let receipts_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM prize_receipts")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);
        let users_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);
        let audit_logs_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM audit_logs")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);

        let ok = ping_ok && fk_violations == 0;
        Ok(IntegrityReport {
            ok,
            integrity_check: if ping_ok {
                "ok".to_string()
            } else {
                "error".to_string()
            },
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
