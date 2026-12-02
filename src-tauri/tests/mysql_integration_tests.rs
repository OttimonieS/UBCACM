use app_lib::db::{
    hash_password, ActorContext, Database, DbError, DrawSettingsRecord, ParticipantInput,
    PrizeInput, PrizeReceiptInput, LATEST_SCHEMA_VERSION,
};
use app_lib::mysql_config::MySqlConfig;
use futures_util::future::join_all;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::{Mutex, MutexGuard};
use uuid::Uuid;

static TEST_DB_MUTEX: Mutex<()> = Mutex::const_new(());

struct TempTestDir(PathBuf);

impl TempTestDir {
    fn new(prefix: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("{}-{}", prefix, Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("create temp test dir");
        Self(dir)
    }
}

impl Drop for TempTestDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn resolve_test_database_url() -> String {
    std::env::var("TEST_DATABASE_URL").unwrap_or_else(|_| {
        "mysql://marathon_test:GbdTestMySql%232026@127.0.0.1:3307/citraland_test_rust".to_string()
    })
}

async fn setup_clean_db() -> (MutexGuard<'static, ()>, Arc<Database>, TempTestDir) {
    let guard = TEST_DB_MUTEX.lock().await;
    let tmp = TempTestDir::new("gbd-mysql-int");
    let data_dir = tmp.0.join("data");
    let backup_dir = tmp.0.join("backups");
    let url = resolve_test_database_url();

    let args = vec![
        "mysql_integration_tests".to_string(),
        "--database-url".to_string(),
        url,
        "--data-dir".to_string(),
        data_dir.to_string_lossy().to_string(),
        "--backup-dir".to_string(),
        backup_dir.to_string_lossy().to_string(),
        "--db-pool-max".to_string(),
        "24".to_string(),
    ];

    let cfg =
        MySqlConfig::from_args_and_env(&args, Some(data_dir)).expect("valid test MySQL config");
    let db = Database::connect_mysql(&cfg)
        .await
        .expect("connect to live MySQL 8 test instance");

    // Reset all tables cleanly in FK-safe order so each test starts from a deterministic state.
    let delete_statements = [
        "DELETE FROM prize_receipts",
        "DELETE FROM draws",
        "DELETE FROM participants",
        "DELETE FROM prizes",
        "DELETE FROM categories",
        "DELETE FROM user_sessions",
        "DELETE FROM users",
        "DELETE FROM audit_logs",
        "DELETE FROM stage_state",
        "DELETE FROM idempotency_keys",
        "DELETE FROM backup_history",
        "DELETE FROM receipt_sequences",
        "DELETE FROM draw_settings",
    ];
    for stmt in delete_statements {
        sqlx::query(stmt)
            .execute(&db.pool)
            .await
            .expect("clean table before test");
    }

    sqlx::query(
        "INSERT INTO draw_settings (
            id, event_name, event_subtitle, allow_multiple_wins,
            animation_duration_seconds, countdown_seconds, accent_color,
            sound_enabled, bgm_volume, sfx_volume
         ) VALUES ('default', 'GRAND BIB DRAW', 'ANNUAL INTERNATIONAL MARATHON CHAMPIONSHIP', 0, 4.0, 3, '#0056b3', 1, 0.35, 0.75)",
    )
    .execute(&db.pool)
    .await
    .expect("seed default draw_settings");

    db.seed_defaults_if_empty()
        .await
        .expect("re-seed default users and prizes");

    (guard, Arc::new(db), tmp)
}

#[tokio::test]
async fn test_01_mysql_config_validation_and_credential_redaction() {
    let args_sqlite_type = vec![
        "app".to_string(),
        "--db-type".to_string(),
        "sqlite".to_string(),
        "--database-url".to_string(),
        "mysql://user:secretPass@127.0.0.1:3307/db".to_string(),
    ];
    let err = MySqlConfig::from_args_and_env(&args_sqlite_type, None).unwrap_err();
    assert!(matches!(err, DbError::Config(_)));
    assert!(err.to_string().contains("not supported"));

    let args_legacy_db = vec![
        "app".to_string(),
        "--db".to_string(),
        "legacy.sqlite".to_string(),
    ];
    let err2 = MySqlConfig::from_args_and_env(&args_legacy_db, None).unwrap_err();
    assert!(matches!(err2, DbError::Config(_)));
    assert!(err2.to_string().contains("Refusing to fall back to SQLite"));

    let redacted = DbError::sanitize_message(
        "error connecting to mysql://marathon_test:SuperSecret99!@127.0.0.1:3307/db",
    );
    assert!(!redacted.contains("SuperSecret99!"));
    assert!(redacted.contains(":***@"));
}

#[tokio::test]
async fn test_02_migrations_auth_legacy_upgrade_and_sessions() {
    let (_guard, db, _tmp) = setup_clean_db().await;

    let report = db.verify_integrity().await.expect("verify integrity");
    assert!(report.ok);
    assert_eq!(report.foreign_key_violations, 0);
    assert_eq!(report.schema_version, LATEST_SCHEMA_VERSION);

    // Default seeded users & prizes
    let users = db.get_users().await.expect("get users");
    assert_eq!(users.len(), 4);
    assert!(users
        .iter()
        .any(|u| u.username == "operator" && u.role == "crm_operator"));
    assert!(users
        .iter()
        .any(|u| u.username == "caller" && u.role == "calling_officer"));
    assert!(users
        .iter()
        .any(|u| u.username == "receipt" && u.role == "receipt_officer"));
    assert!(users
        .iter()
        .any(|u| u.username == "overview" && u.role == "overview_viewer"));

    let op = db
        .auth_login("OPERATOR", "Operator2026!")
        .await
        .expect("case-insensitive login");
    assert_eq!(op.role, "crm_operator");

    assert!(db.auth_login("operator", "WrongPass!").await.is_err());

    // Legacy SHA-256 user transparent upgrade to Argon2id on first login
    let legacy_id = Uuid::new_v4().to_string();
    let legacy_salt = "legacy_salt_2026";
    let legacy_hash = hash_password("LegacyPass#1", legacy_salt);
    sqlx::query(
        "INSERT INTO users (id, username, password_hash, salt, full_name, role, is_active, token_version, created_at, updated_at)
         VALUES (?, 'legacy_caller', ?, ?, 'Legacy Caller', 'calling_officer', 1, 1, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))",
    )
    .bind(&legacy_id)
    .bind(&legacy_hash)
    .bind(legacy_salt)
    .execute(&db.pool)
    .await
    .expect("insert legacy user");

    let upgraded = db
        .auth_login("legacy_caller", "LegacyPass#1")
        .await
        .expect("legacy login succeeds");
    assert_eq!(upgraded.id, legacy_id);

    let (stored_hash, stored_salt): (String, String) =
        sqlx::query_as("SELECT password_hash, salt FROM users WHERE id = ?")
            .bind(&legacy_id)
            .fetch_one(&db.pool)
            .await
            .unwrap();
    assert!(stored_hash.starts_with("$argon2"));
    assert_eq!(stored_salt, "argon2id");

    // Super Admin bootstrap & session revocation
    assert_eq!(db.count_super_admins().await.unwrap(), 0);
    let boot = db
        .bootstrap_super_admin("root_test", Some("RootTestPass#2026"), None, false)
        .await
        .expect("bootstrap super admin");
    assert!(boot.created);
    assert_eq!(boot.user.role, "SUPER_ADMIN");
    assert_eq!(db.count_super_admins().await.unwrap(), 1);

    let s1 = db
        .create_user_session(&boot.user, "127.0.0.1", Some("Device-A"), 3600)
        .await
        .unwrap();
    let s2 = db
        .create_user_session(&boot.user, "127.0.0.1", Some("Device-B"), 3600)
        .await
        .unwrap();
    assert!(db.is_session_valid(&s1.id).await.unwrap());
    assert!(db.is_session_valid(&s2.id).await.unwrap());
    assert_eq!(db.list_active_sessions().await.unwrap().len(), 2);

    assert!(db.revoke_single_session(&s1.id, "root_test").await.unwrap());
    assert!(!db.is_session_valid(&s1.id).await.unwrap());
    assert!(db.is_session_valid(&s2.id).await.unwrap());

    let revoked_cnt = db
        .revoke_user_sessions(&boot.user.id, "root_test")
        .await
        .unwrap();
    assert_eq!(revoked_cnt, 1);
    assert!(!db.is_session_valid(&s2.id).await.unwrap());
    let reloaded = db.get_user_by_id(&boot.user.id).await.unwrap().unwrap();
    assert!(reloaded.token_version > boot.user.token_version);

    // Self password rotation
    let rotated = db
        .change_own_password(&boot.user.id, "RootTestPass#2026", "NewRootPass#2026!")
        .await
        .unwrap();
    assert!(!rotated.must_change_password);
    assert!(db
        .auth_login("root_test", "NewRootPass#2026!")
        .await
        .is_ok());

    db.close().await;
}

#[tokio::test]
async fn test_03_participants_categories_prizes_and_fk_constraints() {
    let (_guard, db, _tmp) = setup_clean_db().await;

    // Leading-zero Bib preservation & case-insensitive uniqueness
    let p1 = db
        .insert_participant(ParticipantInput {
            bib_number: "000042".to_string(),
            full_name: "Alice Zero".to_string(),
            category: "10K".to_string(),
            eligibility_status: Some("eligible".to_string()),
        })
        .await
        .expect("insert leading-zero bib");
    assert_eq!(p1.bib_number, "000042");

    let dup_err = db
        .insert_participant(ParticipantInput {
            bib_number: "000042".to_string(),
            full_name: "Dup".to_string(),
            category: "10K".to_string(),
            eligibility_status: None,
        })
        .await
        .unwrap_err();
    assert!(dup_err.is_conflict_or_fk());

    // Batch import + upsert
    let batch = db
        .batch_import_participants(
            vec![
                ParticipantInput {
                    bib_number: "000042".to_string(),
                    full_name: "Alice Updated".to_string(),
                    category: "21K".to_string(),
                    eligibility_status: Some("eligible".to_string()),
                },
                ParticipantInput {
                    bib_number: "000099".to_string(),
                    full_name: "Bob Runner".to_string(),
                    category: "5K".to_string(),
                    eligibility_status: Some("eligible".to_string()),
                },
            ],
            true,
        )
        .await
        .expect("batch import");
    assert_eq!(batch.updated_count, 1);
    assert_eq!(batch.imported_count, 1);

    let stats = db.get_participant_stats().await.unwrap();
    assert_eq!(stats.total, 2);
    assert_eq!(stats.eligible, 2);

    // Categories CRUD & safe participant reassignment on delete
    let cats = db.admin_get_categories().await.unwrap();
    let cat_5k = cats.iter().find(|c| c.name == "5K").unwrap().clone();
    let cat_21k = cats.iter().find(|c| c.name == "21K").unwrap().clone();
    assert_eq!(cat_5k.participant_count, 1);

    let block_del = db
        .admin_delete_category(&cat_5k.id, None)
        .await
        .unwrap_err();
    assert!(block_del.is_conflict_or_fk());

    db.admin_delete_category(&cat_5k.id, Some(&cat_21k.id))
        .await
        .expect("delete category with reassignment");

    let parts_21k = db
        .get_participants(None, Some("21K".to_string()), None, None, None)
        .await
        .unwrap();
    assert_eq!(parts_21k.len(), 2);

    // Prize creation, draw FK preservation & archival vs hard delete
    let prize = db
        .insert_prize(PrizeInput {
            name: "Snapshot Watch".to_string(),
            description: "Original Prize".to_string(),
            image_path: None,
            image_settings_json: None,
            image_settings: Some(serde_json::json!({"scale": 1.15})),
            prize_tier: "special".to_string(),
            quantity: 2,
            display_order: Some(9),
            animation_style: Some("spin".to_string()),
            status: Some("active".to_string()),
        })
        .await
        .unwrap();
    assert_eq!(prize.remaining_quantity, 2);

    let draws = db.execute_multi_draw(&prize.id, 1).await.unwrap();
    let draw_id = draws[0].id.clone();
    let drawn_participant_id = draws[0].participant_id.clone();

    assert!(db.confirm_winner(&draw_id).await.unwrap());

    // Cannot delete participant with historical draw
    let del_part_err = db
        .delete_participant(&drawn_participant_id)
        .await
        .unwrap_err();
    assert!(del_part_err.is_conflict_or_fk());

    // Reducing quantity below confirmed count fails validation
    let qty_err = db
        .update_prize(
            &prize.id,
            PrizeInput {
                name: "Renamed Watch".to_string(),
                description: "Updated".to_string(),
                image_path: None,
                image_settings_json: None,
                image_settings: None,
                prize_tier: "special".to_string(),
                quantity: 0,
                display_order: None,
                animation_style: None,
                status: None,
            },
        )
        .await
        .unwrap_err();
    assert!(matches!(qty_err, DbError::Validation(_)));

    // Renaming prize preserves historical prize_name_snapshot in draws and receipts
    assert!(db
        .update_prize(
            &prize.id,
            PrizeInput {
                name: "Renamed Watch V2".to_string(),
                description: "Updated".to_string(),
                image_path: None,
                image_settings_json: None,
                image_settings: None,
                prize_tier: "special".to_string(),
                quantity: 2,
                display_order: None,
                animation_style: None,
                status: None,
            },
        )
        .await
        .unwrap());

    let draw_after_rename = db.get_draw_by_id(&draw_id).await.unwrap().unwrap();
    assert_eq!(draw_after_rename.prize_name, "Snapshot Watch");

    let rec = db
        .create_receipt(PrizeReceiptInput {
            draw_id: draw_id.clone(),
            event_name: None,
            participant_name: None,
            bib_number: None,
            prize_name: None,
            prize_category: None,
            recipient_id_card: Some("3578000011112222".to_string()),
            handover_date: None,
            recipient_signature: None,
            authorized_staff: "Receipt Staff".to_string(),
            authorized_staff_signature: None,
            status: Some("issued".to_string()),
            notes: Some("Handover check".to_string()),
        })
        .await
        .unwrap();
    assert_eq!(rec.prize_name, "Snapshot Watch");

    // Deleting a drawn prize archives it rather than hard-deleting draws
    assert!(db.delete_prize(&prize.id).await.unwrap());
    let archived = db.get_prize_by_id(&prize.id).await.unwrap().unwrap();
    assert_eq!(archived.status.as_deref(), Some("archived"));

    db.close().await;
}

#[tokio::test]
async fn test_04_skip_unskip_admin_correction_monitor_backup_and_idempotency() {
    let (_guard, db, _tmp) = setup_clean_db().await;

    for i in 1..=6 {
        db.insert_participant(ParticipantInput {
            bib_number: format!("{:06}", i),
            full_name: format!("Runner {:02}", i),
            category: "10K".to_string(),
            eligibility_status: Some("eligible".to_string()),
        })
        .await
        .unwrap();
    }

    let prizes = db.get_prizes().await.unwrap();
    let prize = prizes
        .into_iter()
        .find(|p| p.prize_tier == "grand")
        .unwrap();
    assert_eq!(prize.quantity, 1);

    let draws = db.execute_multi_draw(&prize.id, 1).await.unwrap();
    let draw_id = draws[0].id.clone();
    assert!(db.confirm_winner(&draw_id).await.unwrap());

    // Stock should now be 0
    assert_eq!(
        db.get_prize_by_id(&prize.id)
            .await
            .unwrap()
            .unwrap()
            .remaining_quantity,
        0
    );

    // Skip restores stock back to 1
    assert!(db
        .update_winner_call_status(&draw_id, "skipped", None, Some("No show".to_string()))
        .await
        .unwrap());
    assert_eq!(
        db.get_prize_by_id(&prize.id)
            .await
            .unwrap()
            .unwrap()
            .remaining_quantity,
        1
    );

    // Un-skip consumes stock back to 0
    assert!(db
        .update_winner_call_status(&draw_id, "confirmed", Some("Returned".to_string()), None)
        .await
        .unwrap());
    assert_eq!(
        db.get_prize_by_id(&prize.id)
            .await
            .unwrap()
            .unwrap()
            .remaining_quantity,
        0
    );

    // Admin correction invalidate_or_revoke restores stock back to 1
    let actor = ActorContext {
        username: Some("super".to_string()),
        role: Some("SUPER_ADMIN".to_string()),
        client_ip: Some("127.0.0.1".to_string()),
    };
    let (_before, after) = db
        .admin_correct_winner(
            &draw_id,
            "invalidate_or_revoke",
            "Disqualified post-check",
            &actor,
        )
        .await
        .unwrap();
    assert_eq!(after.draw_status, "invalidated");
    assert_eq!(
        db.get_prize_by_id(&prize.id)
            .await
            .unwrap()
            .unwrap()
            .remaining_quantity,
        1
    );

    // Idempotency store, get, and prune
    db.store_idempotency(
        "key-abc",
        "POST",
        "/api/draws/execute",
        Some("operator"),
        201,
        r#"{"ok":true}"#,
    )
    .await
    .unwrap();
    let cached = db
        .get_idempotency("key-abc", "POST", "/api/draws/execute")
        .await
        .unwrap()
        .unwrap();
    assert_eq!(cached.0, 201);
    assert_eq!(db.prune_expired_idempotency(24).await.unwrap(), 0);

    // Overview & Monitor
    let overview = db.admin_get_overview().await.unwrap();
    assert_eq!(overview.total_participants, 6);
    assert_eq!(overview.total_invalidated_draws, 1);

    let monitor = db.admin_get_database_monitor().await.unwrap();
    assert!(monitor.database_type.contains("MySQL"));
    assert!(monitor.foreign_keys_enabled);
    assert!(monitor.total_tables >= 14);
    assert!(!monitor
        .active_config_summary
        .to_string()
        .contains("GbdTestMySql"));

    // Pure-Rust consistent SQL backup export
    let backup = db.create_backup("manual").await.unwrap();
    assert!(backup.size_bytes > 500);
    let sql_dump = std::fs::read_to_string(&backup.file_path).unwrap();
    assert!(sql_dump.contains("SET FOREIGN_KEY_CHECKS = 0;"));
    assert!(sql_dump.contains("INSERT IGNORE INTO `participants`"));
    assert_eq!(db.list_backups().await.unwrap().len(), 1);

    // Settings update
    let mut settings: DrawSettingsRecord = db.get_settings().await.unwrap();
    settings.allow_multiple_wins = true;
    assert!(db.update_settings(settings.clone()).await.unwrap());
    assert!(db.get_settings().await.unwrap().allow_multiple_wins);

    db.close().await;
}

#[tokio::test]
async fn test_05_concurrency_multi_draw_and_stock_safety() {
    let (_guard, db, _tmp) = setup_clean_db().await;

    for i in 1..=25 {
        db.insert_participant(ParticipantInput {
            bib_number: format!("{:06}", i),
            full_name: format!("Concurrent Runner {}", i),
            category: "21K".to_string(),
            eligibility_status: Some("eligible".to_string()),
        })
        .await
        .unwrap();
    }

    let prize = db
        .insert_prize(PrizeInput {
            name: "Parallel Draw Prize".to_string(),
            description: "Concurrency test".to_string(),
            image_path: None,
            image_settings_json: None,
            image_settings: None,
            prize_tier: "special".to_string(),
            quantity: 5,
            display_order: Some(0),
            animation_style: None,
            status: Some("active".to_string()),
        })
        .await
        .unwrap();

    // Launch 12 parallel execute_multi_draw calls of qty=1 against remaining_quantity=5
    let tasks = (0..12).map(|_| {
        let db = Arc::clone(&db);
        let pid = prize.id.clone();
        async move { db.execute_multi_draw(&pid, 1).await }
    });
    let results = join_all(tasks).await;

    let mut winners = Vec::new();
    let mut validation_rejections = 0usize;
    for res in results {
        match res {
            Ok(list) => winners.extend(list),
            Err(DbError::Validation(_)) => validation_rejections += 1,
            Err(other) => panic!("Unexpected DB error under concurrent draw: {:?}", other),
        }
    }

    assert_eq!(winners.len(), 5, "Exactly 5 pending draws should succeed");
    assert_eq!(validation_rejections, 7);
    let unique_participants: HashSet<String> =
        winners.iter().map(|w| w.participant_id.clone()).collect();
    assert_eq!(
        unique_participants.len(),
        5,
        "Concurrent draws must never pick duplicate winners under !allow_multiple_wins"
    );

    db.close().await;
}

#[tokio::test]
async fn test_06_concurrency_confirm_winner_and_skip_recovery() {
    let (_guard, db, _tmp) = setup_clean_db().await;

    for i in 1..=10 {
        db.insert_participant(ParticipantInput {
            bib_number: format!("{:06}", i),
            full_name: format!("Confirm Runner {}", i),
            category: "10K".to_string(),
            eligibility_status: Some("eligible".to_string()),
        })
        .await
        .unwrap();
    }

    let prize = db
        .insert_prize(PrizeInput {
            name: "Confirm Guard Prize".to_string(),
            description: "Concurrent confirm safety".to_string(),
            image_path: None,
            image_settings_json: None,
            image_settings: None,
            prize_tier: "main".to_string(),
            quantity: 3,
            display_order: Some(0),
            animation_style: None,
            status: Some("active".to_string()),
        })
        .await
        .unwrap();

    let draws = db.execute_multi_draw(&prize.id, 3).await.unwrap();
    let first_draw_id = draws[0].id.clone();

    // Race 8 simultaneous confirm_winner calls on the SAME draw ID
    let confirm_races = join_all((0..8).map(|_| {
        let db = Arc::clone(&db);
        let did = first_draw_id.clone();
        async move { db.confirm_winner(&did).await }
    }))
    .await;

    let mut true_count = 0usize;
    for r in confirm_races {
        let ok = r.expect("confirm_winner should never error unexpectedly");
        if ok {
            true_count += 1;
        }
    }
    assert_eq!(
        true_count, 1,
        "Exactly one confirm_winner race may return true; rest must be idempotent no-ops"
    );

    let prize_after_one = db.get_prize_by_id(&prize.id).await.unwrap().unwrap();
    assert_eq!(
        prize_after_one.remaining_quantity, 2,
        "Stock must decrement once from 3 -> 2 despite 8 concurrent confirm attempts"
    );

    // Confirm remaining 2 concurrently + race skip/confirm recovery
    let rem_results = join_all(draws[1..].iter().map(|d| {
        let db = Arc::clone(&db);
        let did = d.id.clone();
        async move { db.confirm_winner(&did).await }
    }))
    .await;
    assert!(rem_results.into_iter().all(|r| r.unwrap()));
    assert_eq!(
        db.get_prize_by_id(&prize.id)
            .await
            .unwrap()
            .unwrap()
            .remaining_quantity,
        0
    );

    db.close().await;
}

#[tokio::test]
async fn test_07_concurrency_receipt_sequences_and_stage_state() {
    let (_guard, db, _tmp) = setup_clean_db().await;

    for i in 1..=20 {
        db.insert_participant(ParticipantInput {
            bib_number: format!("{:06}", i),
            full_name: format!("Receipt Runner {}", i),
            category: "5K".to_string(),
            eligibility_status: Some("eligible".to_string()),
        })
        .await
        .unwrap();
    }

    let prize = db
        .insert_prize(PrizeInput {
            name: "Receipt Seq Prize".to_string(),
            description: "15 parallel receipts".to_string(),
            image_path: None,
            image_settings_json: None,
            image_settings: None,
            prize_tier: "lucky".to_string(),
            quantity: 15,
            display_order: Some(0),
            animation_style: None,
            status: Some("active".to_string()),
        })
        .await
        .unwrap();

    let draws = db.execute_multi_draw(&prize.id, 15).await.unwrap();
    for d in &draws {
        assert!(db.confirm_winner(&d.id).await.unwrap());
    }

    // Fire 15 parallel create_receipt calls simultaneously
    let receipt_results = join_all(draws.iter().enumerate().map(|(idx, d)| {
        let db = Arc::clone(&db);
        let did = d.id.clone();
        async move {
            db.create_receipt(PrizeReceiptInput {
                draw_id: did,
                event_name: None,
                participant_name: None,
                bib_number: None,
                prize_name: None,
                prize_category: None,
                recipient_id_card: Some(format!("ID-{:04}", idx + 1)),
                handover_date: None,
                recipient_signature: None,
                authorized_staff: format!("Staff {}", idx + 1),
                authorized_staff_signature: None,
                status: Some("issued".to_string()),
                notes: None,
            })
            .await
        }
    }))
    .await;

    let mut numbers = HashSet::new();
    for res in receipt_results {
        let rec = res.expect("concurrent create_receipt must succeed");
        numbers.insert(rec.receipt_number);
    }
    assert_eq!(
        numbers.len(),
        15,
        "All 15 concurrent receipts must get unique sequential receipt_number values"
    );

    // Fire 20 parallel set_stage_state calls simultaneously
    let stage_results = join_all((0..20).map(|idx| {
        let db = Arc::clone(&db);
        async move {
            let json_payload = format!(r#"{{"scene":"READY","seq":{}}}"#, idx);
            db.set_stage_state(&json_payload).await
        }
    }))
    .await;

    let mut revisions = HashSet::new();
    for res in stage_results {
        let st = res.expect("concurrent set_stage_state must succeed");
        revisions.insert(st.revision);
    }
    assert_eq!(revisions.len(), 20, "Zero lost revision increments allowed");

    db.close().await;
}
