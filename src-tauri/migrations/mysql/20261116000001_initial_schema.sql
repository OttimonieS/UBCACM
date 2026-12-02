-- Phase 2 MySQL 8.0+ Migration DDL (Baseline Schema Equivalent to SQLite v1 + v2)
-- Target Engine: MySQL 8.0+ InnoDB, utf8mb4, strict SQL mode safe
-- Note: Large JSON / Base64 columns use MEDIUMTEXT / LONGTEXT (>64KB observed live sizes).
-- Ensure server setting max_allowed_packet >= 67108864 (64M).

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INT NOT NULL,
  name VARCHAR(128) NOT NULL,
  applied_at DATETIME(6) NOT NULL,
  PRIMARY KEY (version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS participants (
  id VARCHAR(36) NOT NULL,
  bib_number VARCHAR(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  full_name VARCHAR(255) NOT NULL,
  category VARCHAR(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  eligibility_status VARCHAR(32) NOT NULL DEFAULT 'eligible',
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_participants_bib_number (bib_number),
  KEY idx_participants_category (category),
  KEY idx_participants_eligibility (eligibility_status),
  KEY idx_participants_pool_scan (eligibility_status, bib_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS prizes (
  id VARCHAR(36) NOT NULL,
  name VARCHAR(255) NOT NULL,
  description VARCHAR(1024) NOT NULL DEFAULT '',
  image_path MEDIUMTEXT NULL,
  image_settings_json TEXT NULL,
  prize_tier VARCHAR(32) NOT NULL DEFAULT 'lucky',
  quantity INT NOT NULL DEFAULT 1,
  remaining_quantity INT NOT NULL DEFAULT 1,
  display_order INT NOT NULL DEFAULT 0,
  animation_style VARCHAR(64) NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  version INT NOT NULL DEFAULT 1,
  updated_by VARCHAR(128) NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NULL,
  PRIMARY KEY (id),
  KEY idx_prizes_order (display_order),
  KEY idx_prizes_status_order (status, display_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS draws (
  id VARCHAR(36) NOT NULL,
  prize_id VARCHAR(36) NOT NULL,
  participant_id VARCHAR(36) NOT NULL,
  bib_number_snapshot VARCHAR(64) NOT NULL,
  participant_name_snapshot VARCHAR(255) NOT NULL,
  category_snapshot VARCHAR(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  candidate_pool_size INT NOT NULL,
  draw_status VARCHAR(32) NOT NULL DEFAULT 'pending_confirmation',
  invalidation_reason TEXT NULL,
  call_status VARCHAR(32) NOT NULL DEFAULT 'pending_call',
  call_notes TEXT NULL,
  skip_reason TEXT NULL,
  called_at DATETIME(6) NULL,
  receipt_status VARCHAR(32) NOT NULL DEFAULT 'pending',
  receipt_id VARCHAR(36) NULL,
  draw_batch_id VARCHAR(36) NULL,
  batch_index INT NULL,
  batch_total INT NULL,
  version INT NOT NULL DEFAULT 1,
  updated_by VARCHAR(128) NULL,
  drawn_at DATETIME(6) NOT NULL,
  confirmed_at DATETIME(6) NULL,
  updated_at DATETIME(6) NULL,
  PRIMARY KEY (id),
  KEY idx_draws_prize (prize_id),
  KEY idx_draws_participant (participant_id),
  KEY idx_draws_status (draw_status),
  KEY idx_draws_batch (draw_batch_id),
  KEY idx_draws_drawn_at (drawn_at),
  CONSTRAINT fk_draws_prize
    FOREIGN KEY (prize_id) REFERENCES prizes (id)
    ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT fk_draws_participant
    FOREIGN KEY (participant_id) REFERENCES participants (id)
    ON DELETE RESTRICT ON UPDATE NO ACTION
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS prize_receipts (
  id VARCHAR(36) NOT NULL,
  receipt_number VARCHAR(64) NOT NULL,
  draw_id VARCHAR(36) NOT NULL,
  event_name VARCHAR(255) NOT NULL,
  participant_name VARCHAR(255) NOT NULL,
  bib_number VARCHAR(64) NOT NULL,
  prize_name VARCHAR(255) NOT NULL,
  prize_category VARCHAR(128) NOT NULL,
  recipient_id_card VARCHAR(128) NULL,
  handover_date VARCHAR(64) NOT NULL,
  recipient_signature MEDIUMTEXT NULL,
  authorized_staff VARCHAR(255) NOT NULL,
  authorized_staff_signature MEDIUMTEXT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'issued',
  notes TEXT NULL,
  version INT NOT NULL DEFAULT 1,
  updated_by VARCHAR(128) NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_receipts_number (receipt_number),
  UNIQUE KEY uq_receipts_draw (draw_id),
  KEY idx_receipts_bib (bib_number),
  KEY idx_receipts_created (created_at),
  CONSTRAINT fk_receipts_draw
    FOREIGN KEY (draw_id) REFERENCES draws (id)
    ON DELETE RESTRICT ON UPDATE NO ACTION
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS draw_settings (
  id VARCHAR(32) NOT NULL,
  event_name VARCHAR(255) NOT NULL DEFAULT 'GRAND BIB DRAW',
  event_subtitle VARCHAR(255) NOT NULL DEFAULT 'ANNUAL INTERNATIONAL MARATHON CHAMPIONSHIP',
  event_logo_url MEDIUMTEXT NULL,
  allow_multiple_wins TINYINT(1) NOT NULL DEFAULT 0,
  animation_duration_seconds DOUBLE NOT NULL DEFAULT 10.0,
  countdown_seconds INT NOT NULL DEFAULT 3,
  accent_color VARCHAR(32) NOT NULL DEFAULT '#f5b942',
  sound_enabled TINYINT(1) NOT NULL DEFAULT 0,
  bgm_volume DOUBLE NOT NULL DEFAULT 0.65,
  sfx_volume DOUBLE NOT NULL DEFAULT 0.85,
  animation_config_json LONGTEXT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(36) NOT NULL,
  username VARCHAR(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  salt VARCHAR(64) NOT NULL,
  full_name VARCHAR(255) NOT NULL,
  role VARCHAR(64) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  last_login_at DATETIME(6) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username),
  KEY idx_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id VARCHAR(36) NOT NULL,
  action VARCHAR(128) NOT NULL,
  entity_type VARCHAR(64) NOT NULL,
  entity_id VARCHAR(128) NULL,
  details TEXT NOT NULL,
  actor_username VARCHAR(128) NULL,
  actor_role VARCHAR(64) NULL,
  client_ip VARCHAR(64) NULL,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_audit_created (created_at),
  KEY idx_audit_entity (entity_type, entity_id),
  KEY idx_audit_actor (actor_username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stage_state (
  id VARCHAR(32) NOT NULL,
  payload_json LONGTEXT NOT NULL,
  revision BIGINT NOT NULL DEFAULT 1,
  updated_at DATETIME(6) NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS idempotency_keys (
  `key` VARCHAR(128) NOT NULL,
  method VARCHAR(16) NOT NULL,
  path VARCHAR(255) NOT NULL,
  actor VARCHAR(128) NULL,
  status_code SMALLINT UNSIGNED NOT NULL,
  response_json LONGTEXT NOT NULL,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (`key`),
  KEY idx_idempotency_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS backup_history (
  id VARCHAR(36) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  file_path VARCHAR(512) NOT NULL,
  size_bytes BIGINT NOT NULL,
  trigger_type VARCHAR(32) NOT NULL,
  integrity_status VARCHAR(32) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_backup_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Default settings row matching SQLite migration initialization
INSERT IGNORE INTO draw_settings (
  id, event_name, event_subtitle, event_logo_url,
  allow_multiple_wins, animation_duration_seconds, countdown_seconds,
  accent_color, sound_enabled, bgm_volume, sfx_volume, animation_config_json
) VALUES (
  'default',
  'GRAND BIB DRAW',
  'ANNUAL INTERNATIONAL MARATHON CHAMPIONSHIP',
  NULL,
  0,
  10.0,
  3,
  '#f5b942',
  0,
  0.65,
  0.85,
  NULL
);

INSERT IGNORE INTO schema_migrations (version, name, applied_at) VALUES
  (1, 'baseline_v1', UTC_TIMESTAMP(6)),
  (2, 'centralized_sync_and_reliability_v2', UTC_TIMESTAMP(6));
