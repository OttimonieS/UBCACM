-- Reconcile prizes.remaining_quantity against confirmed non-skipped draws (v7)
UPDATE prizes p
SET p.remaining_quantity = GREATEST(
  0,
  CAST(p.quantity AS SIGNED) - (
    SELECT COUNT(*)
    FROM draws d
    WHERE d.prize_id = p.id
      AND d.draw_status = 'confirmed'
      AND (d.call_status IS NULL OR d.call_status <> 'skipped')
  )
);

INSERT IGNORE INTO schema_migrations (version, name, applied_at) VALUES
  (7, 'reconcile_prize_stock_v7', UTC_TIMESTAMP(6));
