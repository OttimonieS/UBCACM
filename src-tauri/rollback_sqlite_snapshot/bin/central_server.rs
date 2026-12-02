use app_lib::auth_token::TokenSigner;
use app_lib::db::Database;
use app_lib::events::EventHub;
use app_lib::server::{resolve_default_static_dir, start_server, ServerRuntimeConfig};
use serde_json::json;
use std::path::PathBuf;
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

fn resolve_default_db_path() -> PathBuf {
    #[cfg(target_os = "windows")]
    if let Some(appdata) = std::env::var_os("APPDATA").or_else(|| std::env::var_os("LOCALAPPDATA"))
    {
        return PathBuf::from(appdata)
            .join("com.drawing.app")
            .join("grand_bib_draw.sqlite");
    }
    #[cfg(not(target_os = "windows"))]
    if let Some(xdg) = std::env::var_os("XDG_DATA_HOME") {
        return PathBuf::from(xdg)
            .join("com.drawing.app")
            .join("grand_bib_draw.sqlite");
    } else if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home)
            .join(".local/share/com.drawing.app")
            .join("grand_bib_draw.sqlite");
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            return dir.join("grand_bib_draw.sqlite");
        }
    }
    PathBuf::from("grand_bib_draw.sqlite")
}

fn wait_if_interactive(has_cli_args: bool) {
    if !has_cli_args {
        eprintln!("\nPress Enter to exit...");
        let mut buf = String::new();
        let _ = std::io::stdin().read_line(&mut buf);
    }
}

fn has_flag(args: &[String], flag: &str) -> bool {
    args.iter().any(|a| a == flag)
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().collect();
    let is_bootstrap_cmd = args.get(1).map(|s| s == "bootstrap-super-admin").unwrap_or(false);
    let has_cli_args = args.len() > 1;

    let bind_host = parse_arg_or_env(&args, "--host", "GBD_HOST")
        .unwrap_or_else(|| "0.0.0.0".to_string());
    let port: u16 = parse_arg_or_env(&args, "--port", "GBD_PORT")
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(8787);
    let db_path = parse_arg_or_env(&args, "--db", "GBD_DB_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(resolve_default_db_path);
    let backup_dir = parse_arg_or_env(&args, "--backup-dir", "GBD_BACKUP_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            db_path
                .parent()
                .filter(|p| !p.as_os_str().is_empty())
                .map(|p| p.join("backups"))
                .unwrap_or_else(|| PathBuf::from("backups"))
        });

    if is_bootstrap_cmd {
        if let Some(parent) = db_path.parent() {
            if !parent.as_os_str().is_empty() {
                let _ = std::fs::create_dir_all(parent);
            }
        }
        let db = match Database::new_with_backup_dir(db_path.clone(), backup_dir.clone()) {
            Ok(db) => db,
            Err(err) => {
                eprintln!("ERROR: Failed to initialize SQLite database: {}", err);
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

        match db.bootstrap_super_admin(
            &username,
            explicit_pass.as_deref(),
            full_name.as_deref(),
            require_rotation,
        ) {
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
                        "db_path": db_path.to_string_lossy(),
                    })
                );
                std::process::exit(0);
            }
            Err(err) => {
                eprintln!("ERROR: Failed to bootstrap SUPER_ADMIN: {}", err);
                std::process::exit(1);
            }
        }
    }

    let secret_path = db_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(|p| p.join(".server_secret"))
        .unwrap_or_else(|| PathBuf::from(".server_secret"));
    let static_dir = parse_arg_or_env(&args, "--static-dir", "GBD_STATIC_DIR")
        .map(PathBuf::from)
        .or_else(resolve_default_static_dir);
    let backup_interval_secs: u64 =
        parse_arg_or_env(&args, "--backup-interval-secs", "GBD_BACKUP_INTERVAL_SECS")
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(600);

    // Check port availability before touching SQLite so two host servers never race on the DB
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

    if let Some(parent) = db_path.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = std::fs::create_dir_all(parent);
        }
    }

    let db = match Database::new_with_backup_dir(db_path.clone(), backup_dir.clone()) {
        Ok(db) => Arc::new(db),
        Err(err) => {
            eprintln!("ERROR: Failed to initialize central SQLite database: {}", err);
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
            && db.count_super_admins().unwrap_or(0) == 0
        {
            let env_name = std::env::var("GBD_SUPER_ADMIN_NAME").ok();
            let _ = db.bootstrap_super_admin(&env_user, Some(&env_pass), env_name.as_deref(), false);
        }
    }
    let signer = Arc::new(TokenSigner::load_or_create(Some(&secret_path)));
    let hub = Arc::new(EventHub::new());

    let cfg = ServerRuntimeConfig {
        mode: "host".to_string(),
        bind_host: bind_host.clone(),
        port,
        remote_url: String::new(),
        backup_interval_secs,
    };

    let handle = match start_server(db, signer, hub, cfg, static_dir.clone(), None).await {
        Ok(handle) => handle,
        Err(err) => {
            eprintln!("ERROR: Failed to start Central Server on {}:{} -> {}", bind_host, port, err);
            eprintln!("Hint: Close any existing Grand Bib Draw desktop app or central_server instance using port {}, or pass --port <PORT>.", port);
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

    println!(
        "{}",
        json!({
            "status": "listening",
            "bind_host": bind_host,
            "port": actual_port,
            "local_url": local_url,
            "lan_urls": lan_urls,
            "db_path": db_path.to_string_lossy(),
            "backup_dir": backup_dir.to_string_lossy(),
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
        eprintln!("  Database       : {}", db_path.to_string_lossy());
        match &static_dir {
            Some(dir) => eprintln!("  Frontend Assets: {}", dir.to_string_lossy()),
            None => eprintln!("  WARNING: 'dist/' folder not found. Run 'npm run build' to serve the Web UI."),
        }
        eprintln!("------------------------------------------------------------");
        eprintln!("  Keep this window open while clients are connected.");
        eprintln!("  Open the Local Web UI URL above in Chrome / Edge.");
        eprintln!("  Press Ctrl+C to stop cleanly.");
        eprintln!("============================================================\n");
    }

    // Wait for Ctrl+C to shut down cleanly
    let _ = tokio::signal::ctrl_c().await;
    handle.shutdown();
}
