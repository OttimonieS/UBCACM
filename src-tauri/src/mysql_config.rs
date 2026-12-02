use serde::{Deserialize, Serialize};
use sqlx::mysql::{MySqlConnectOptions, MySqlPoolOptions, MySqlSslMode};
use sqlx::{ConnectOptions, MySqlPool};
use std::fmt;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::time::Duration;

#[derive(Debug, Clone)]
pub enum DbError {
    Conflict(String),
    ForeignKey(String),
    NotFound(String),
    TransientLock(String),
    Validation(String),
    Config(String),
    Database(String),
    Internal(String),
}

impl DbError {
    pub fn is_transient_lock(&self) -> bool {
        matches!(self, DbError::TransientLock(_))
    }

    pub fn is_conflict_or_fk(&self) -> bool {
        matches!(self, DbError::Conflict(_) | DbError::ForeignKey(_))
    }

    pub fn sanitize_message(raw: &str) -> String {
        if !raw.contains("mysql://") {
            return raw.to_string();
        }
        let mut out = String::with_capacity(raw.len());
        let mut rest = raw;
        while let Some(pos) = rest.find("mysql://") {
            out.push_str(&rest[..pos + 8]);
            let after_scheme = &rest[pos + 8..];
            let url_end = after_scheme
                .find(|c: char| c.is_whitespace() || matches!(c, '\'' | '"' | ')' | '>' | ','))
                .unwrap_or(after_scheme.len());
            let url_slice = &after_scheme[..url_end];
            if let Some(at_pos) = url_slice.rfind('@') {
                let auth = &url_slice[..at_pos];
                if let Some(colon_pos) = auth.find(':') {
                    out.push_str(&auth[..colon_pos]);
                    out.push_str(":***");
                } else {
                    out.push_str(auth);
                }
                out.push_str(&url_slice[at_pos..]);
            } else {
                out.push_str(url_slice);
            }
            rest = &after_scheme[url_end..];
        }
        out.push_str(rest);
        out
    }

    pub fn from_sqlx(err: sqlx::Error) -> Self {
        match err {
            sqlx::Error::RowNotFound => DbError::NotFound("Record not found".to_string()),
            sqlx::Error::Database(db_err) => {
                let mysql_num = db_err
                    .try_downcast_ref::<sqlx::mysql::MySqlDatabaseError>()
                    .map(|e| e.number());
                let code = db_err.code().map(|c| c.into_owned()).unwrap_or_default();
                let msg = Self::sanitize_message(db_err.message());
                match mysql_num {
                    Some(1062) => DbError::Conflict(format!("UNIQUE constraint failed: {}", msg)),
                    Some(1451) | Some(1452) => {
                        DbError::ForeignKey(format!("FOREIGN KEY constraint failed: {}", msg))
                    }
                    Some(1213) | Some(1205) => DbError::TransientLock(msg),
                    Some(1406) | Some(1292) | Some(1364) | Some(1048) => DbError::Validation(msg),
                    _ => match code.as_str() {
                        "23000" if msg.contains("Duplicate entry") => {
                            DbError::Conflict(format!("UNIQUE constraint failed: {}", msg))
                        }
                        "23000" if msg.to_ascii_lowercase().contains("foreign key") => {
                            DbError::ForeignKey(format!("FOREIGN KEY constraint failed: {}", msg))
                        }
                        "40001" => DbError::TransientLock(msg),
                        _ => DbError::Database(format!(
                            "MySQL error ({}/{}): {}",
                            code,
                            mysql_num
                                .map(|n| n.to_string())
                                .unwrap_or_else(|| "?".to_string()),
                            msg
                        )),
                    },
                }
            }
            sqlx::Error::PoolTimedOut => {
                DbError::Database("Timed out acquiring a MySQL connection from pool".to_string())
            }
            other => DbError::Database(Self::sanitize_message(&other.to_string())),
        }
    }
}

impl fmt::Display for DbError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            DbError::Conflict(m)
            | DbError::ForeignKey(m)
            | DbError::NotFound(m)
            | DbError::TransientLock(m)
            | DbError::Validation(m)
            | DbError::Config(m)
            | DbError::Database(m)
            | DbError::Internal(m) => write!(f, "{}", m),
        }
    }
}

impl std::error::Error for DbError {}

impl From<sqlx::Error> for DbError {
    fn from(value: sqlx::Error) -> Self {
        Self::from_sqlx(value)
    }
}

impl From<String> for DbError {
    fn from(value: String) -> Self {
        if value.contains("UNIQUE")
            || value.contains("already taken")
            || value.contains("already exists")
            || value.contains("already been created")
        {
            DbError::Conflict(value)
        } else if value.contains("FOREIGN KEY") || value.contains("Cannot delete") {
            DbError::ForeignKey(value)
        } else if value.contains("not found") || value.contains("Record not found") {
            DbError::NotFound(value)
        } else {
            DbError::Validation(value)
        }
    }
}

impl From<&str> for DbError {
    fn from(value: &str) -> Self {
        Self::from(value.to_string())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SanitizedDbSummary {
    pub db_type: String,
    pub driver: String,
    pub host: String,
    pub port: u16,
    pub database_name: String,
    pub ssl_mode: String,
    pub tls_enabled: bool,
    pub pool_min: u32,
    pub pool_max: u32,
    pub acquire_timeout_secs: u64,
}

impl Default for SanitizedDbSummary {
    fn default() -> Self {
        Self {
            db_type: "mysql".to_string(),
            driver: "sqlx 0.8 (mysql + runtime-tokio + tls-rustls)".to_string(),
            host: "127.0.0.1".to_string(),
            port: 3306,
            database_name: String::new(),
            ssl_mode: "PREFERRED".to_string(),
            tls_enabled: true,
            pool_min: 2,
            pool_max: 16,
            acquire_timeout_secs: 10,
        }
    }
}

#[derive(Debug, Clone)]
pub struct MySqlReadinessInfo {
    pub version: String,
    pub storage_engine: String,
    pub schema_charset: String,
    pub schema_collation: String,
}

#[derive(Debug, Clone)]
pub struct MySqlConfig {
    pub db_type: String,
    pub database_url: Option<String>,
    pub host: String,
    pub port: u16,
    pub database: String,
    pub username: String,
    pub password: String,
    pub ssl_mode: String,
    pub pool_min: u32,
    pub pool_max: u32,
    pub acquire_timeout_secs: u64,
    pub wait_db_secs: u64,
    pub data_dir: PathBuf,
    pub backup_dir: PathBuf,
    pub log_dir: PathBuf,
    pub loaded_env_files: Vec<PathBuf>,
}

pub fn parse_arg_value(args: &[String], flag: &str) -> Option<String> {
    for i in 0..args.len() {
        if args[i] == flag {
            if let Some(val) = args.get(i + 1) {
                return Some(val.clone());
            }
        } else if let Some(rest) = args[i].strip_prefix(&format!("{}=", flag)) {
            return Some(rest.to_string());
        }
    }
    None
}

pub fn redact_sensitive(raw: &str, secret: &str) -> String {
    let sanitized = DbError::sanitize_message(raw);
    if secret.trim().is_empty() {
        return sanitized;
    }
    sanitized.replace(secret, "***")
}

fn load_single_dotenv(path: &Path) -> bool {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return false;
    };
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let cleaned = trimmed.strip_prefix("export ").unwrap_or(trimmed).trim();
        if let Some((k, v)) = cleaned.split_once('=') {
            let key = k.trim();
            let val = v.trim().trim_matches('"').trim_matches('\'');
            let already_set = std::env::var(key)
                .map(|existing| !existing.trim().is_empty())
                .unwrap_or(false);
            if !key.is_empty() && !already_set {
                std::env::set_var(key, val);
            }
        }
    }
    true
}

pub fn candidate_env_paths(args: &[String], default_data_dir: Option<&Path>) -> Vec<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    let mut push_unique = |p: PathBuf| {
        if !p.as_os_str().is_empty() && !candidates.iter().any(|c| c == &p) {
            candidates.push(p);
        }
    };

    if let Some(explicit) = parse_arg_value(args, "--config")
        .or_else(|| parse_arg_value(args, "--env-file"))
        .or_else(|| {
            std::env::var("GBD_ENV_FILE")
                .ok()
                .filter(|s| !s.trim().is_empty())
        })
    {
        push_unique(PathBuf::from(explicit));
    }

    if let Some(cli_data_dir) = parse_arg_value(args, "--data-dir") {
        push_unique(PathBuf::from(cli_data_dir).join(".env"));
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            push_unique(exe_dir.join(".env"));
            push_unique(exe_dir.join("config").join(".env"));
            if let Some(parent) = exe_dir.parent() {
                push_unique(parent.join(".env"));
                push_unique(parent.join("config").join(".env"));
            }
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        push_unique(cwd.join(".env"));
    }

    #[cfg(target_os = "windows")]
    if let Some(program_data) = std::env::var_os("ProgramData") {
        push_unique(
            PathBuf::from(program_data)
                .join("GrandBibDraw")
                .join(".env"),
        );
    }

    if let Some(dir) = default_data_dir {
        push_unique(dir.join(".env"));
    }
    push_unique(resolve_default_data_dir().join(".env"));
    candidates
}

pub fn load_dotenv_file_if_present(dir: &Path) {
    for path in [dir.join(".env"), PathBuf::from(".env")] {
        let _ = load_single_dotenv(&path);
    }
}

pub fn resolve_default_log_dir(data_dir: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let canonical = std::env::var_os("ProgramData")
            .map(|pd| PathBuf::from(pd).join("GrandBibDraw").join("logs"));
        if let Some(dir) = canonical {
            if data_dir
                .to_string_lossy()
                .to_ascii_lowercase()
                .contains("programdata\\grandbibdraw")
            {
                return dir;
            }
        }
    }
    data_dir.join("logs")
}

pub fn resolve_default_data_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    if let Some(appdata) = std::env::var_os("APPDATA").or_else(|| std::env::var_os("LOCALAPPDATA"))
    {
        return PathBuf::from(appdata).join("com.drawing.app");
    }
    #[cfg(not(target_os = "windows"))]
    if let Some(xdg) = std::env::var_os("XDG_DATA_HOME") {
        return PathBuf::from(xdg).join("com.drawing.app");
    } else if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home).join(".local/share/com.drawing.app");
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            return dir.to_path_buf();
        }
    }
    PathBuf::from(".")
}

fn parse_ssl_mode(raw: &str) -> Result<MySqlSslMode, DbError> {
    match raw.trim().to_ascii_uppercase().as_str() {
        "" | "PREFERRED" => Ok(MySqlSslMode::Preferred),
        "DISABLED" => Ok(MySqlSslMode::Disabled),
        "REQUIRED" => Ok(MySqlSslMode::Required),
        "VERIFY_CA" => Ok(MySqlSslMode::VerifyCa),
        "VERIFY_IDENTITY" => Ok(MySqlSslMode::VerifyIdentity),
        other => Err(DbError::Config(format!(
            "Unsupported DB_SSL_MODE '{}'. Expected DISABLED, PREFERRED, REQUIRED, VERIFY_CA, or VERIFY_IDENTITY.",
            other
        ))),
    }
}

impl MySqlConfig {
    pub fn from_args_and_env(
        args: &[String],
        default_data_dir: Option<PathBuf>,
    ) -> Result<Self, DbError> {
        let is_legacy_sqlite_only_flag = parse_arg_value(args, "--db").is_some()
            && parse_arg_value(args, "--database-url").is_none()
            && std::env::var("DATABASE_URL")
                .map(|v| v.trim().is_empty())
                .unwrap_or(true)
            && std::env::var("DB_HOST")
                .map(|v| v.trim().is_empty())
                .unwrap_or(true);

        let mut loaded_env_files: Vec<PathBuf> = Vec::new();
        if !is_legacy_sqlite_only_flag {
            for candidate in candidate_env_paths(args, default_data_dir.as_deref()) {
                if load_single_dotenv(&candidate) {
                    loaded_env_files.push(candidate);
                }
            }
        }

        let resolved_data_dir = parse_arg_value(args, "--data-dir")
            .or_else(|| {
                std::env::var("GBD_DATA_DIR")
                    .ok()
                    .filter(|s| !s.trim().is_empty())
            })
            .map(PathBuf::from)
            .or(default_data_dir)
            .unwrap_or_else(resolve_default_data_dir);

        if !is_legacy_sqlite_only_flag {
            let extra_env = resolved_data_dir.join(".env");
            if !loaded_env_files.iter().any(|p| p == &extra_env) && load_single_dotenv(&extra_env) {
                loaded_env_files.push(extra_env);
            }
        }

        let db_type = parse_arg_value(args, "--db-type")
            .or_else(|| std::env::var("DB_TYPE").ok())
            .unwrap_or_else(|| "mysql".to_string())
            .trim()
            .to_ascii_lowercase();

        if db_type != "mysql" {
            return Err(DbError::Config(format!(
                "Explicit database driver '{}' is not supported by this MySQL-backed build. Set DB_TYPE=mysql (never falling back silently to SQLite).",
                db_type
            )));
        }

        if parse_arg_value(args, "--db").is_some()
            && parse_arg_value(args, "--database-url").is_none()
            && std::env::var("DATABASE_URL").is_err()
            && std::env::var("DB_HOST").is_err()
        {
            return Err(DbError::Config(
                "Legacy SQLite flag '--db' was supplied without MySQL configuration. Refusing to fall back to SQLite; configure DATABASE_URL or DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD."
                    .to_string(),
            ));
        }

        let database_url = parse_arg_value(args, "--database-url")
            .or_else(|| std::env::var("DATABASE_URL").ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let host = parse_arg_value(args, "--db-host")
            .or_else(|| std::env::var("DB_HOST").ok())
            .unwrap_or_else(|| "127.0.0.1".to_string())
            .trim()
            .to_string();

        let port: u16 = parse_arg_value(args, "--db-port")
            .or_else(|| std::env::var("DB_PORT").ok())
            .and_then(|s| s.trim().parse::<u16>().ok())
            .unwrap_or(3306);

        let database = parse_arg_value(args, "--db-name")
            .or_else(|| std::env::var("DB_NAME").ok())
            .unwrap_or_default()
            .trim()
            .to_string();

        let username = parse_arg_value(args, "--db-user")
            .or_else(|| std::env::var("DB_USER").ok())
            .unwrap_or_default()
            .trim()
            .to_string();

        let password = std::env::var("DB_PASSWORD").unwrap_or_default();

        let ssl_mode = parse_arg_value(args, "--db-ssl-mode")
            .or_else(|| std::env::var("DB_SSL_MODE").ok())
            .unwrap_or_else(|| "PREFERRED".to_string())
            .trim()
            .to_ascii_uppercase();
        let _ = parse_ssl_mode(&ssl_mode)?;

        let pool_min: u32 = std::env::var("DB_POOL_MIN")
            .ok()
            .and_then(|s| s.trim().parse::<u32>().ok())
            .unwrap_or(2)
            .clamp(1, 32);

        let pool_max: u32 = parse_arg_value(args, "--db-pool-max")
            .or_else(|| std::env::var("DB_POOL_MAX").ok())
            .and_then(|s| s.trim().parse::<u32>().ok())
            .unwrap_or(16)
            .max(pool_min)
            .clamp(1, 100);

        let acquire_timeout_secs: u64 = std::env::var("DB_ACQUIRE_TIMEOUT_SECS")
            .ok()
            .and_then(|s| s.trim().parse::<u64>().ok())
            .unwrap_or(10)
            .clamp(2, 60);

        let wait_db_secs: u64 = parse_arg_value(args, "--wait-db-secs")
            .or_else(|| std::env::var("DB_WAIT_SECS").ok())
            .and_then(|s| s.trim().parse::<u64>().ok())
            .unwrap_or(15)
            .clamp(0, 120);

        let backup_dir = parse_arg_value(args, "--backup-dir")
            .or_else(|| {
                std::env::var("GBD_BACKUP_DIR")
                    .ok()
                    .filter(|s| !s.trim().is_empty())
            })
            .map(PathBuf::from)
            .unwrap_or_else(|| resolved_data_dir.join("backups"));

        let log_dir = parse_arg_value(args, "--log-dir")
            .or_else(|| {
                std::env::var("GBD_LOG_DIR")
                    .ok()
                    .filter(|s| !s.trim().is_empty())
            })
            .map(PathBuf::from)
            .unwrap_or_else(|| resolve_default_log_dir(&resolved_data_dir));

        if let Some(ref url) = database_url {
            if !url.starts_with("mysql://") {
                return Err(DbError::Config(
                    "Invalid DATABASE_URL: must begin with 'mysql://'.".to_string(),
                ));
            }
            let opts = MySqlConnectOptions::from_str(url).map_err(|e| {
                DbError::Config(format!(
                    "Invalid MySQL DATABASE_URL syntax: {}",
                    DbError::sanitize_message(&e.to_string())
                ))
            })?;
            let derived_host = opts.get_host().to_string();
            let derived_port = opts.get_port();
            let derived_db = opts.get_database().unwrap_or("").to_string();
            if derived_db.trim().is_empty() {
                return Err(DbError::Config(
                    "MySQL DATABASE_URL must include a target database/schema name (e.g. mysql://user:pass@127.0.0.1:3306/citraland_marathon).".to_string(),
                ));
            }
            return Ok(Self {
                db_type,
                database_url,
                host: derived_host,
                port: derived_port,
                database: derived_db,
                username: String::new(),
                password: String::new(),
                ssl_mode,
                pool_min,
                pool_max,
                acquire_timeout_secs,
                wait_db_secs,
                data_dir: resolved_data_dir,
                backup_dir,
                log_dir,
                loaded_env_files,
            });
        }

        if host.is_empty() || database.is_empty() || username.is_empty() || password.is_empty() {
            return Err(DbError::Config(
                "MySQL configuration incomplete. Provide DATABASE_URL or all of DB_HOST, DB_PORT, DB_NAME, DB_USER, and DB_PASSWORD (never falling back to SQLite)."
                    .to_string(),
            ));
        }

        Ok(Self {
            db_type,
            database_url: None,
            host,
            port,
            database,
            username,
            password,
            ssl_mode,
            pool_min,
            pool_max,
            acquire_timeout_secs,
            wait_db_secs,
            data_dir: resolved_data_dir,
            backup_dir,
            log_dir,
            loaded_env_files,
        })
    }

    pub async fn validate_readiness(
        &self,
        pool: &MySqlPool,
    ) -> Result<MySqlReadinessInfo, DbError> {
        let row: (String, String) = sqlx::query_as(
            "SELECT CAST(VERSION() AS CHAR), CAST(@@default_storage_engine AS CHAR)",
        )
        .fetch_one(pool)
        .await
        .map_err(DbError::from_sqlx)?;

        let schema_row: Option<(String, String)> = sqlx::query_as(
            "SELECT CAST(DEFAULT_CHARACTER_SET_NAME AS CHAR), CAST(DEFAULT_COLLATION_NAME AS CHAR) FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?",
        )
        .bind(&self.database)
        .fetch_optional(pool)
        .await
        .map_err(DbError::from_sqlx)?;

        let (schema_charset, schema_collation) =
            schema_row.unwrap_or_else(|| ("unknown".to_string(), "unknown".to_string()));

        Ok(MySqlReadinessInfo {
            version: row.0,
            storage_engine: row.1,
            schema_charset,
            schema_collation,
        })
    }

    pub fn build_connect_options(&self) -> Result<MySqlConnectOptions, DbError> {
        let ssl = parse_ssl_mode(&self.ssl_mode)?;
        let opts = if let Some(ref url) = self.database_url {
            let mut parsed = MySqlConnectOptions::from_str(url).map_err(|e| {
                DbError::Config(format!(
                    "Invalid MySQL connection URL: {}",
                    DbError::sanitize_message(&e.to_string())
                ))
            })?;
            if std::env::var("DB_SSL_MODE").is_ok() {
                parsed = parsed.ssl_mode(ssl);
            }
            parsed
        } else {
            MySqlConnectOptions::new()
                .host(&self.host)
                .port(self.port)
                .username(&self.username)
                .password(&self.password)
                .database(&self.database)
                .ssl_mode(ssl)
        };

        // Keep noisy query text out of logs; enforce UTC + InnoDB lock wait timeout cleanly.
        Ok(opts.disable_statement_logging().clone())
    }

    pub fn sanitized_summary(&self) -> SanitizedDbSummary {
        SanitizedDbSummary {
            db_type: "mysql".to_string(),
            driver: "sqlx 0.8 (mysql + runtime-tokio + tls-rustls)".to_string(),
            host: self.host.clone(),
            port: self.port,
            database_name: self.database.clone(),
            ssl_mode: self.ssl_mode.clone(),
            tls_enabled: self.ssl_mode != "DISABLED",
            pool_min: self.pool_min,
            pool_max: self.pool_max,
            acquire_timeout_secs: self.acquire_timeout_secs,
        }
    }

    pub async fn connect_pool(&self) -> Result<MySqlPool, DbError> {
        let opts = self.build_connect_options()?;
        let acquire_dur = Duration::from_secs(self.acquire_timeout_secs);

        let pool_opts = MySqlPoolOptions::new()
            .min_connections(self.pool_min)
            .max_connections(self.pool_max)
            .acquire_timeout(acquire_dur)
            .idle_timeout(Duration::from_secs(300))
            .max_lifetime(Duration::from_secs(1800))
            .test_before_acquire(true)
            .after_connect(|conn, _meta| {
                Box::pin(async move {
                    sqlx::Executor::execute(
                        conn,
                        "SET time_zone = '+00:00', SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION', SESSION innodb_lock_wait_timeout = 10",
                    )
                    .await?;
                    Ok(())
                })
            });

        let deadline = std::time::Instant::now() + Duration::from_secs(self.wait_db_secs);
        let mut attempt = 0u32;
        loop {
            attempt += 1;
            match pool_opts.clone().connect_with(opts.clone()).await {
                Ok(pool) => {
                    sqlx::query("SELECT 1")
                        .execute(&pool)
                        .await
                        .map_err(DbError::from_sqlx)?;
                    return Ok(pool);
                }
                Err(err) => {
                    if std::time::Instant::now() >= deadline {
                        return Err(DbError::Database(format!(
                            "Failed to connect to MySQL at {}:{} (schema '{}') after {} attempt(s): {}",
                            self.host,
                            self.port,
                            self.database,
                            attempt,
                            DbError::sanitize_message(&err.to_string())
                        )));
                    }
                    tokio::time::sleep(Duration::from_millis(500)).await;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_redact_sensitive_removes_url_and_literal_passwords() {
        let msg = "connect failed on mysql://marathon_app:Sup3rSecret!@127.0.0.1:3306/citraland_marathon with token Sup3rSecret!";
        let redacted = redact_sensitive(msg, "Sup3rSecret!");
        assert!(!redacted.contains("Sup3rSecret!"));
        assert!(redacted.contains("marathon_app:***@127.0.0.1:3306"));
    }

    #[test]
    fn test_candidate_env_paths_include_exe_dir_and_data_dir() {
        let args = vec!["central_server.exe".to_string()];
        let custom_data = PathBuf::from("C:\\Temp\\gbd_data");
        let paths = candidate_env_paths(&args, Some(&custom_data));
        assert!(paths.iter().any(|p| p == &custom_data.join(".env")));
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                assert!(paths.iter().any(|p| p == &dir.join(".env")));
            }
        }
    }
}
