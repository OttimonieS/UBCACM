-- Dynamic Prize Tier Management Schema (v4)
-- Supports creating, editing, ordering, toggling, and deleting (with prize reassignment) custom Prize Tiers
-- while preserving existing Grand/Main/Special/Lucky defaults and widening tier snapshot columns.

CREATE TABLE IF NOT EXISTS prize_tiers (
  id VARCHAR(64) NOT NULL,
  code VARCHAR(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  label VARCHAR(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  badge_tone VARCHAR(24) NOT NULL DEFAULT 'neutral',
  description VARCHAR(1024) NOT NULL DEFAULT '',
  display_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_prize_tiers_code (code),
  UNIQUE KEY uq_prize_tiers_label (label),
  KEY idx_prize_tiers_order (display_order, label)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Widen prize_tier columns so custom tier slugs up to 64 characters never truncate
ALTER TABLE prizes
  MODIFY COLUMN prize_tier VARCHAR(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'lucky';

ALTER TABLE draws
  MODIFY COLUMN prize_tier_snapshot VARCHAR(64) COLLATE utf8mb4_unicode_ci NULL;

-- Seed the 4 standard default prize tiers once on migration
INSERT IGNORE INTO prize_tiers (
  id, code, label, badge_tone, description, display_order, is_active, created_at, updated_at
) VALUES
  ('tier-grand', 'grand', 'Grand Prize', 'gold', 'Pinnacle flagship marathon awards & exclusive celebration', 1, 1, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6)),
  ('tier-main', 'main', 'Main Prize', 'blue', 'Featured primary event prizes', 2, 1, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6)),
  ('tier-special', 'special', 'Special Prize', 'teal', 'Special category and performance prizes', 3, 1, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6)),
  ('tier-lucky', 'lucky', 'Lucky Draw', 'neutral', 'General runner doorprize & appreciation tier', 4, 1, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6));

INSERT IGNORE INTO schema_migrations (version, name, applied_at) VALUES
  (4, 'prize_tier_management_v4', UTC_TIMESTAMP(6));
