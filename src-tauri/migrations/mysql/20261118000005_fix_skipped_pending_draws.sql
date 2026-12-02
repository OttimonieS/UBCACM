-- Normalize legacy skipped draws that were still marked pending_confirmation (v6)
UPDATE draws
SET draw_status = 'confirmed',
    confirmed_at = COALESCE(confirmed_at, updated_at, drawn_at)
WHERE draw_status = 'pending_confirmation'
  AND call_status = 'skipped';

INSERT IGNORE INTO schema_migrations (version, name, applied_at) VALUES
  (6, 'fix_skipped_pending_draws_v6', UTC_TIMESTAMP(6));
