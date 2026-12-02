-- Phase 2 MySQL 8.0+ Migration DDL (Schema v3 Governance + Atomic Receipt Sequence)
-- Matches live SQLite schema_version = 3 (categories, user_sessions, security/snapshot/diff columns)
-- Plus MySQL-specific receipt_sequences table eliminating COUNT(*)+1 receipt collisions.

CREATE TABLE IF NOT EXISTS categories (
  id VARCHAR(64) NOT NULL,
  name VARCHAR(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  description VARCHAR(1024) NOT NULL DEFAULT '',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  display_order INT NOT NULL DEFAULT 0,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_categories_name (name),
  KEY idx_categories_order (display_order, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Note: Execute in version-gated SQLx migration (or check information_schema.COLUMNS if re-running manually).
ALTER TABLE users
  ADD COLUMN token_version BIGINT NOT NULL DEFAULT 1,
  ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN password_status VARCHAR(32) NOT NULL DEFAULT 'set',
  ADD COLUMN password_changed_at DATETIME(6) NULL,
  ADD COLUMN created_by VARCHAR(128) NULL;

CREATE TABLE IF NOT EXISTS user_sessions (
  id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  username VARCHAR(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  role VARCHAR(64) NOT NULL,
  ip VARCHAR(64) NOT NULL,
  device_name VARCHAR(255) NULL,
  issued_at DATETIME(6) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  last_seen_at DATETIME(6) NOT NULL,
  revoked_at DATETIME(6) NULL,
  revoked_by VARCHAR(128) NULL,
  PRIMARY KEY (id),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_active (revoked_at, expires_at),
  CONSTRAINT fk_sessions_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE ON UPDATE NO ACTION
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE draws
  ADD COLUMN prize_name_snapshot VARCHAR(255) NULL AFTER prize_id,
  ADD COLUMN prize_tier_snapshot VARCHAR(32) NULL AFTER prize_name_snapshot;

ALTER TABLE audit_logs
  ADD COLUMN previous_value LONGTEXT NULL AFTER client_ip,
  ADD COLUMN new_value LONGTEXT NULL AFTER previous_value,
  ADD COLUMN result VARCHAR(32) NOT NULL DEFAULT 'success' AFTER new_value;

-- Backfill draw prize snapshots on migrated databases if populated prior to v3
UPDATE draws d
JOIN prizes p ON d.prize_id = p.id
SET
  d.prize_name_snapshot = COALESCE(NULLIF(d.prize_name_snapshot, ''), p.name),
  d.prize_tier_snapshot = COALESCE(NULLIF(d.prize_tier_snapshot, ''), p.prize_tier)
WHERE d.id <> ''
  AND (
    d.prize_name_snapshot IS NULL
    OR d.prize_name_snapshot = ''
    OR d.prize_tier_snapshot IS NULL
    OR d.prize_tier_snapshot = ''
  );

-- Atomic rollback-safe receipt sequence counter for REC-YYYY-NNNN generation
CREATE TABLE IF NOT EXISTS receipt_sequences (
  seq_key VARCHAR(32) NOT NULL,
  next_val BIGINT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME(6) NOT NULL,
  PRIMARY KEY (seq_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO receipt_sequences (seq_key, next_val, updated_at)
VALUES ('REC-2026', 0, UTC_TIMESTAMP(6));

INSERT IGNORE INTO schema_migrations (version, name, applied_at) VALUES
  (3, 'super_admin_and_governance_v3', UTC_TIMESTAMP(6));
