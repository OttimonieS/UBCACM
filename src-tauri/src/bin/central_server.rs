use app_lib::auth_token::TokenSigner;
use app_lib::db::Database;
use app_lib::events::EventHub;
use app_lib::mysql_config::{
    candidate_env_paths, redact_sensitive, resolve_default_data_dir, resolve_default_log_dir,
    MySqlConfig,
};
use app_lib::server::{resolve_default_static_dir, start_server, ServerRuntimeConfig};
use chrono::Utc;
use serde_json::json;
use std::io::{IsTerminal, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;

fn parse_arg_or_env(args: &[String], flag: &str, env_key: &str) -> Option<String> {
    for i in 0..args.len() {
        if args[i] == flag {
            if let Some(val) = args.get(i + 1) {
                return Some(val.clone());
            }
        } else if let Some(rest) = args[i].strip_prefix(&format!("{}=", flag)) {
            return Some(rest.to_string());
        }
    }
    std::env::var(env_key).ok().filter(|v| !v.trim().is_empty())
}

fn wait_if_interactive(has_cli_args: bool) {
    if !has_cli_args && std::io::stdin().is_terminal() {
        eprintln!("\nPress Enter to exit...");
        let mut buf = String::new();
        let _ = std::io::stdin().read_line(&mut buf);
    }
}

fn append_daily_log(log_dir: &Path, level: &str, msg: &str, secret_to_redact: &str) {
    if std::fs::create_dir_all(log_dir).is_err() {
        return;
    }
    let today = Utc::now().format("%Y%m%d");
    let log_file = log_dir.join(format!("central_server_{}.log", today));
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_file)
    {
        let clean = redact_sensitive(msg, secret_to_redact);
        let _ = writeln!(f, "[{}] [{}] {}", Utc::now().to_rfc3339(), level, clean);
    }
}

fn has_flag(args: &[String], flag: &str) -> bool {
    args.iter().any(|a| a == flag)
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().collect();
    let is_bootstrap_cmd = args
        .get(1)
        .map(|s| s == "bootstrap-super-admin")
        .unwrap_or(false);
    let has_cli_args = args.len() > 1;
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));
    let cwd_dir = std::env::current_dir().ok();

    let mysql_cfg = match MySqlConfig::from_args_and_env(&args, None) {
        Ok(cfg) => cfg,
        Err(err) => {
            let clean_err = redact_sensitive(&err.to_string(), "");
            let fallback_log_dir = resolve_default_log_dir(&resolve_default_data_dir());
            let checked = candidate_env_paths(&args, None);
            eprintln!("ERROR: {}", clean_err);
            eprintln!(
                "Executable Dir: {}",
                exe_dir
                    .as_ref()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|| "<unknown>".to_string())
            );
            eprintln!(
                "Working Dir   : {}",
                cwd_dir
                    .as_ref()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|| "<unknown>".to_string())
            );
            eprintln!("Checked .env configuration paths:");
            for p in &checked {
                let mark = if p.is_file() { "FOUND" } else { "missing" };
                eprintln!("  - [{}] {}", mark, p.display());
            }
            eprintln!(
                "Fix: Place a '.env' file next to central_server.exe (or in C:\\ProgramData\\GrandBibDraw\\.env) containing DB_TYPE=mysql, DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD (never falling back to SQLite)."
            );
            append_daily_log(&fallback_log_dir, "ERROR", &clean_err, "");
            wait_if_interactive(has_cli_args);
            std::process::exit(1);
        }
    };

    if is_bootstrap_cmd {
        let _ = std::fs::create_dir_all(&mysql_cfg.data_dir);
        let _ = std::fs::create_dir_all(&mysql_cfg.backup_dir);

        let db = match Database::connect_mysql(&mysql_cfg).await {
            Ok(db) => db,
            Err(err) => {
                eprintln!("ERROR: Failed to connect to MySQL database: {}", err);
                std::process::exit(1);
            }
        };

        let username = parse_arg_or_env(&args, "--username", "GBD_SUPER_ADMIN_USERNAME")
            .unwrap_or_else(|| "sysadmin".to_string());
        let generate_temp = has_flag(&args, "--generate-temp");
        let explicit_pass = if generate_temp {
            None
        } else {
            parse_arg_or_env(&args, "--password", "GBD_SUPER_ADMIN_PASSWORD")
        };
        let full_name = parse_arg_or_env(&args, "--name", "GBD_SUPER_ADMIN_NAME");
        let require_rotation = generate_temp || has_flag(&args, "--require-rotation");

        match db
            .bootstrap_super_admin(
                &username,
                explicit_pass.as_deref(),
                full_name.as_deref(),
                require_rotation,
            )
            .await
        {
            Ok(res) => {
                println!(
                    "{}",
                    json!({
                        "status": "super_admin_provisioned",
                        "created": res.created,
                        "user_id": res.user.id,
                        "username": res.user.username,
                        "role": res.user.role,
                        "must_change_password": res.user.must_change_password,
                        "temporary_password": res.temporary_password,
                        "db_type": db.db_summary.db_type,
                        "db_host": db.db_summary.host,
                        "db_port": db.db_summary.port,
                        "db_name": db.db_summary.database_name,
                    })
                );
                db.close().await;
                std::process::exit(0);
            }
            Err(err) => {
                eprintln!("ERROR: Failed to bootstrap SUPER_ADMIN: {}", err);
                db.close().await;
                std::process::exit(1);
            }
        }
    }

    let bind_host =
        parse_arg_or_env(&args, "--host", "GBD_HOST").unwrap_or_else(|| "0.0.0.0".to_string());
    let port: u16 = parse_arg_or_env(&args, "--port", "GBD_PORT")
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(8787);

    let secret_path = mysql_cfg.data_dir.join(".server_secret");
    let static_dir = parse_arg_or_env(&args, "--static-dir", "GBD_STATIC_DIR")
        .map(PathBuf::from)
        .or_else(resolve_default_static_dir);
    let backup_interval_secs: u64 =
        parse_arg_or_env(&args, "--backup-interval-secs", "GBD_BACKUP_INTERVAL_SECS")
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(600);

    // Check port availability before connecting pool/starting server
    if port != 0 {
        if let Err(err) = std::net::TcpListener::bind((bind_host.as_str(), port)) {
            eprintln!(
                "ERROR: Port {}:{} is already in use ({}).",
                bind_host, port, err
            );
            eprintln!(
                "Hint: Central Server may ALREADY be running (e.g. via the Grand Bib Draw desktop app)."
            );
            eprintln!(
                "Open http://127.0.0.1:{} in Chrome/Edge, or close the other server first.",
                port
            );
            wait_if_interactive(has_cli_args);
            std::process::exit(1);
        }
    }

    let _ = std::fs::create_dir_all(&mysql_cfg.data_dir);
    let _ = std::fs::create_dir_all(&mysql_cfg.backup_dir);
    let _ = std::fs::create_dir_all(&mysql_cfg.log_dir);

    let db = match Database::connect_mysql(&mysql_cfg).await {
        Ok(db) => Arc::new(db),
        Err(err) => {
            let clean_err = redact_sensitive(&err.to_string(), &mysql_cfg.password);
            eprintln!(
                "ERROR: Failed to initialize central MySQL database: {}",
                clean_err
            );
            append_daily_log(
                &mysql_cfg.log_dir,
                "ERROR",
                &format!("MySQL connection/migration failure: {}", clean_err),
                &mysql_cfg.password,
            );
            wait_if_interactive(has_cli_args);
            std::process::exit(1);
        }
    };

    let readiness = match mysql_cfg.validate_readiness(&db.pool).await {
        Ok(info) => info,
        Err(err) => {
            let clean_err = redact_sensitive(&err.to_string(), &mysql_cfg.password);
            eprintln!("ERROR: MySQL readiness validation failed: {}", clean_err);
            append_daily_log(
                &mysql_cfg.log_dir,
                "ERROR",
                &format!("MySQL readiness validation failed: {}", clean_err),
                &mysql_cfg.password,
            );
            db.close().await;
            wait_if_interactive(has_cli_args);
            std::process::exit(1);
        }
    };

    if let (Ok(env_user), Ok(env_pass)) = (
        std::env::var("GBD_SUPER_ADMIN_USERNAME"),
        std::env::var("GBD_SUPER_ADMIN_PASSWORD"),
    ) {
        if !env_user.trim().is_empty()
            && !env_pass.trim().is_empty()
            && db.count_super_admins().await.unwrap_or(0) == 0
        {
            let env_name = std::env::var("GBD_SUPER_ADMIN_NAME").ok();
            let _ = db
                .bootstrap_super_admin(&env_user, Some(&env_pass), env_name.as_deref(), false)
                .await;
        }
    }

    let secret_preexisted = secret_path.is_file();
    let signer = Arc::new(TokenSigner::load_or_create(Some(&secret_path)));
    let hub = Arc::new(EventHub::new());
    let env_sources: Vec<String> = mysql_cfg
        .loaded_env_files
        .iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect();

    let cfg = ServerRuntimeConfig {
        mode: "host".to_string(),
        bind_host: bind_host.clone(),
        port,
        remote_url: String::new(),
        backup_interval_secs,
    };

    let handle = match start_server(Arc::clone(&db), signer, hub, cfg, static_dir.clone(), None)
        .await
    {
        Ok(handle) => handle,
        Err(err) => {
            let clean_err = redact_sensitive(&err, &mysql_cfg.password);
            eprintln!(
                "ERROR: Failed to start Central Server on {}:{} -> {}",
                bind_host, port, clean_err
            );
            eprintln!(
                "Hint: Close any existing Grand Bib Draw desktop app or central_server instance using port {}, or pass --port <PORT>.",
                port
            );
            append_daily_log(
                &mysql_cfg.log_dir,
                "ERROR",
                &format!(
                    "HTTP bind failed on {}:{} -> {}",
                    bind_host, port, clean_err
                ),
                &mysql_cfg.password,
            );
            append_daily_log(
                &mysql_cfg.log_dir,
                "ERROR",
                &format!(
                    "HTTP bind failed on {}:{} -> {}",
                    bind_host, port, clean_err
                ),
                &mysql_cfg.password,
            );
            db.close().await;
            wait_if_interactive(has_cli_args);
            std::process::exit(1);
        }
    };

    let actual_port = handle.local_addr.port();
    let local_url = format!("http://127.0.0.1:{}", actual_port);
    let lan_urls: Vec<String> = handle
        .lan_ips
        .iter()
        .map(|ip| format!("http://{}:{}", ip, actual_port))
        .collect();

    append_daily_log(
        &mysql_cfg.log_dir,
        "INFO",
        &format!(
            "Central Server listening on {}:{} | DB mysql://{}:{}/{} (v{} engine={} charset={}/{}) | env={:?} | .server_secret={}",
            bind_host,
            actual_port,
            db.db_summary.host,
            db.db_summary.port,
            db.db_summary.database_name,
            readiness.version,
            readiness.storage_engine,
            readiness.schema_charset,
            readiness.schema_collation,
            env_sources,
            if secret_preexisted { "preserved" } else { "initialized" }
        ),
        &mysql_cfg.password,
    );

    println!(
        "{}",
        json!({
            "status": "listening",
            "bind_host": bind_host,
            "port": actual_port,
            "local_url": local_url,
            "lan_urls": lan_urls,
            "db_type": db.db_summary.db_type,
            "db_host": db.db_summary.host,
            "db_port": db.db_summary.port,
            "db_name": db.db_summary.database_name,
            "mysql_version": readiness.version,
            "storage_engine": readiness.storage_engine,
            "schema_collation": readiness.schema_collation,
            "data_dir": mysql_cfg.data_dir.to_string_lossy(),
            "backup_dir": mysql_cfg.backup_dir.to_string_lossy(),
            "log_dir": mysql_cfg.log_dir.to_string_lossy(),
            "env_sources": env_sources,
            "static_dir": static_dir.as_ref().map(|p| p.to_string_lossy().to_string()),
        })
    );

    if !has_cli_args {
        eprintln!("\n============================================================");
        eprintln!("  BCA x CITRALAND MARATHON 2026 - CENTRAL SERVER RUNNING");
        eprintln!("============================================================");
        eprintln!("  Local Web UI   : {}", local_url);
        for url in &lan_urls {
            eprintln!("  LAN Client URL : {}", url);
        }
        eprintln!(
            "  Database       : mysql://{}:{}/{} (MySQL {} | {} | {})",
            db.db_summary.host,
            db.db_summary.port,
            db.db_summary.database_name,
            readiness.version,
            readiness.storage_engine,
            readiness.schema_collation
        );
        eprintln!(
            "  Config Source  : {}",
            if env_sources.is_empty() {
                "Environment / CLI".to_string()
            } else {
                env_sources.join(", ")
            }
        );
        eprintln!(
            "  Secret Key     : {} ({})",
            secret_path.display(),
            if secret_preexisted {
                "preserved"
            } else {
                "initialized"
            }
        );
        eprintln!(
            "  Backup Dir     : {}",
            mysql_cfg.backup_dir.to_string_lossy()
        );
        eprintln!("  Log Dir        : {}", mysql_cfg.log_dir.to_string_lossy());
        match &static_dir {
            Some(dir) => eprintln!("  Frontend Assets: {}", dir.to_string_lossy()),
            None => eprintln!(
                "  WARNING: 'dist/' folder not found. Place built 'dist/' next to central_server.exe."
            ),
        }
        eprintln!("------------------------------------------------------------");
        eprintln!("  Keep this window open while clients are connected.");
        eprintln!("  Open the Local Web UI URL above in Chrome / Edge.");
        eprintln!("  Press Ctrl+C to stop cleanly.");
        eprintln!("============================================================\n");
    }

    // Wait for Ctrl+C to shut down cleanly
    let _ = tokio::signal::ctrl_c().await;
    append_daily_log(
        &mysql_cfg.log_dir,
        "INFO",
        "Graceful shutdown requested; closing HTTP server and MySQL pool.",
        &mysql_cfg.password,
    );
    handle.shutdown();
    db.close().await;
}
