# MySQL InnoDB Transaction & Concurrency Safety Design

**Status:** Phase 2 Design Deliverable (`rusqlite` Code Untouched)  
**Source of Truth:** Current business logic in [db.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/db.rs), [admin_db.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/admin_db.rs), [server.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/server.rs), and [admin_routes.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/admin_routes.rs)

---

## 1. Concurrency Shift: Single `Mutex<Connection>` -> Concurrent `MySqlPool`

In SQLite, every DB write and transaction inside `Database` acquires `self.conn.lock().unwrap()` — all requests serialize in memory behind one OS mutex.  
In MySQL (`sqlx::MySqlPool`), parallel Axum handlers acquire independent pooled connections and execute simultaneously. Without explicit **InnoDB pessimistic locks (`SELECT ... FOR UPDATE`)** and a **strict lock ordering contract**, simultaneous Stage / Operator / Calling Desk / Receipt Desk / Admin requests would introduce stock overselling, duplicate winner selection, deadlocks (`Error 1213`), receipt number collisions, and lost stage revisions.

---

## 2. Canonical Global Lock Acquisition Hierarchy (Deadlock Prevention)

Every write transaction touching multiple tables **MUST** acquire `FOR UPDATE` row locks in this exact descending order:

```text
1. draw_settings   (row id = 'default')
2. prizes          (row id = prize_id)
3. draws           (row id = draw_id, or pending draws for prize_id)
4. prize_receipts  (row draw_id = draw_id)
5. receipt_sequences (row seq_key = 'REC-2026')
```

- **Rule:** A transaction holding a lock on `draws` MUST NEVER later request a lock on `prizes` or `draw_settings`. Read `draw_id` -> extract `prize_id` in an un-locked lookup (or lock `prizes` first by joined `prize_id`), OR look up `prize_id` non-locked -> immediately `START TRANSACTION` -> lock `prizes` `FOR UPDATE` -> then lock `draws` `FOR UPDATE` (re-verifying `draws.prize_id == prize_id`)!
- **Transient Deadlock / Lock-Wait Retry Helper (`with_mysql_retry`):**
  - Wrap pure retryable idempotent transactions in up to `3` attempts with `25ms * attempt` jittered backoff specifically when MySQL returns `1213` (`ER_LOCK_DEADLOCK`) or `1205` (`ER_LOCK_WAIT_TIMEOUT`) prior to commit.
- **Post-Commit Real-Time Broadcast Rule:**
  - `state.hub.emit(...)` and `audit_logs` reads by other clients MUST occur strictly **after `tx.commit().await?`** succeeds (or write `audit_logs` inside the same `tx` and emit WebSocket events only after commit). Never broadcast WS events before commit.

---

## 3. Critical Transaction Specifications

### A. `execute_multi_draw(prize_id, quantity)` & `execute_secure_draw(prize_id)`

#### Existing SQLite Hazard Under Concurrency
In current [db.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/db.rs#L1397-L1538), `execute_multi_draw` checks `prizes.remaining_quantity >= quantity` and inserts `'pending_confirmation'` rows into `draws`, without subtracting `remaining_quantity` until `confirm_winner`. Under parallel `POST /api/draws/execute` requests, two transactions would both observe `remaining_quantity = 1` and create two pending winners for 1 unit of stock; furthermore, under `!allow_multiple_wins`, two concurrent draws on different prizes could select the same participant before either commits `confirmed`.

#### Safe MySQL InnoDB Transaction Design (`REPEATABLE READ` + `FOR UPDATE`)
```sql
START TRANSACTION;

-- 1. Lock singleton rule row FIRST (serializes pool exclusion safely across concurrent prize draws when !allow_multiple_wins)
SELECT allow_multiple_wins
FROM draw_settings
WHERE id = 'default'
FOR UPDATE;

-- 2. Lock target prize inventory row
SELECT name, prize_tier, quantity, remaining_quantity, status
FROM prizes
WHERE id = ?
FOR UPDATE;
-- Validation: reject 404 if missing; reject 400 if status != 'active' (archived/disabled protection)

-- 3. Lock active pending slots for this prize so concurrent draws cannot over-commit remaining stock
SELECT COUNT(*)
FROM draws
WHERE prize_id = ? AND draw_status = 'pending_confirmation'
FOR UPDATE;
-- Guard: available_to_draw = remaining_quantity - pending_count;
-- Require available_to_draw >= quantity; otherwise ROLLBACK and return 400 ("Prize has only ... remaining/available unallocated stock")

-- 4. Query eligible candidate pool cleanly
-- Note: When allow_multiple_wins == false, exclude confirmed (non-skipped) winners
-- AND active pending_confirmation winners so two unconfirmed multi-draws cannot pick the same runner!
SELECT id, bib_number, full_name, category
FROM participants
WHERE eligibility_status = 'eligible'
  AND (
    ? = 1
    OR id NOT IN (
      SELECT participant_id
      FROM draws
      WHERE draw_status = 'confirmed' AND (call_status IS NULL OR call_status <> 'skipped')
         OR draw_status = 'pending_confirmation'
    )
  )
ORDER BY bib_number ASC;
```
- Perform CSPRNG Fisher-Yates / `swap_remove` sampling using `rand::rngs::OsRng` in Rust memory over `0..pool_size`.
- Loop `0..quantity` inserting rows into `draws` (`prize_id`, `prize_name_snapshot`, `prize_tier_snapshot`, `draw_status = 'pending_confirmation'`, `call_status = 'pending_call'`, `receipt_status = 'pending'`, shared `draw_batch_id`, `batch_index`, `batch_total`, `drawn_at = UTC_TIMESTAMP(6)`) + matching `EXECUTE_MULTI_DRAW` rows into `audit_logs` within the **same transaction**.
- Call `tx.commit().await?`. If **any** insert, validation, or lock fails, `tx` drops/rolls back completely — zero partial batches remain in `draws`!

---

### B. `confirm_winner(draw_id)`

#### Requirements
- Prevent duplicate confirmation (two clicks / retries confirming the same draw twice and decrementing stock twice).
- Prevent negative stock (`remaining_quantity < 0`).
- Obey canonical lock order (`prizes` -> `draws`).

#### Safe MySQL InnoDB Transaction Design
1. First, read `prize_id` cleanly (non-locking single lookup: `SELECT prize_id FROM draws WHERE id = ?` -> `404` if none).
2. Execute transaction:
```sql
START TRANSACTION;

-- 1. Lock parent prize row BEFORE draws row
SELECT quantity, remaining_quantity
FROM prizes
WHERE id = ?
FOR UPDATE;

-- 2. Lock draw row
SELECT draw_status, prize_id, bib_number_snapshot, participant_name_snapshot
FROM draws
WHERE id = ?
FOR UPDATE;
-- Verify draw.prize_id == locked prize_id (sanity guard)
-- If draw_status != 'pending_confirmation': COMMIT/return Ok(false) immediately (no double decrement!)

-- Guard stock availability before confirming
-- If remaining_quantity <= 0: ROLLBACK and return 400 error ("Prize has 0 remaining stock")

UPDATE draws
SET draw_status = 'confirmed',
    call_status = 'confirmed',
    confirmed_at = ?,
    updated_at = ?,
    version = version + 1
WHERE id = ? AND draw_status = 'pending_confirmation';

-- Decrement stock atomically using signed GREATEST arithmetic
UPDATE prizes
SET remaining_quantity = GREATEST(0, remaining_quantity - 1),
    updated_at = ?,
    version = version + 1
WHERE id = ?;

INSERT INTO audit_logs (...) VALUES (...);

COMMIT;
```
- **Concurrency Result:** Only the **first** transaction sees `draw_status = 'pending_confirmation'`; any concurrent second caller waits briefly on the InnoDB `FOR UPDATE` row lock, wakes up seeing `draw_status = 'confirmed'`, decrements nothing, and returns cleanly without corrupting stock. `X-Idempotency-Key` middleware replays the original `200 { ok, draw }` JSON.

---

### C. `update_winner_call_status(draw_id, status, notes, skip_reason)` & `invalidate_winner` / `admin_correct_winner`

#### Existing Deadlock & Race Hazard
When Calling Desk marks a confirmed winner `'skipped'`, stock increases (`MIN(quantity, remaining_quantity + 1)`); if toggled back from `'skipped'` to `'confirmed'`, stock decreases (`MAX(0, remaining_quantity - 1)`). Similarly, `admin_correct_winner` can confirm a pending draw or revoke a confirmed draw. Without locking `prizes` and `draws` in consistent order, simultaneous calls on different drawers or simultaneous skip + confirm race on `prizes.remaining_quantity` or trigger deadlocks.

#### Safe MySQL InnoDB Transaction Design
1. Pre-fetch `prize_id` (`SELECT prize_id FROM draws WHERE id = ?`).
2. `START TRANSACTION`:
   - Lock `prizes WHERE id = ? FOR UPDATE` **first**.
   - Lock `draws WHERE id = ? FOR UPDATE` **second**.
   - Evaluate transition atomically against locked `curr_draw_status` and locked `curr_call_status`:
     - **Confirm pending (Admin recovery):** Same as `confirm_winner`, requires `curr_draw_status == 'pending_confirmation'` and `remaining_quantity > 0`, decrements `GREATEST(0, remaining_quantity - 1)`.
     - **Invalidate / Revoke:** Guard `curr_draw_status != 'invalidated'` and `receipt_status != 'handed_over'`; update `draw_status = 'invalidated'`, increment `version`; if `curr_draw_status == 'confirmed' && curr_call_status != 'skipped'`, restore `remaining_quantity = LEAST(quantity, remaining_quantity + 1)`.
     - **Skip (`call_status = 'skipped'` when `curr_call_status != 'skipped'` and `curr_draw_status == 'confirmed'`):** Restore `remaining_quantity = LEAST(quantity, remaining_quantity + 1)`.
     - **Un-skip (`call_status = 'confirmed'` when `curr_call_status == 'skipped'` and `curr_draw_status == 'confirmed'`):** Verify `remaining_quantity > 0`, decrement `remaining_quantity = GREATEST(0, remaining_quantity - 1)`.
   - Record `audit_logs` (or `record_audit_log_full` with before/after JSON snapshots for `admin_correct_winner`).
   - `COMMIT`.

---

### D. `create_receipt(input)` & Atomic Receipt Sequence (`REC-YYYY-NNNN`)

#### Existing Race Condition
Existing SQLite code runs `SELECT COUNT(*) FROM prize_receipts` and formats `REC-2026-{:04}` (`db.rs:1888-1889`). Concurrent inserts can collide on `UNIQUE(receipt_number)` or miscount if any historical row was removed.

#### Safe MySQL InnoDB Transaction Design
1. Derive year key (e.g. `REC-2026` from `Utc::now().year()`, matching current prefix `"REC-2026-{:04}"`).
2. Inside `START TRANSACTION`:
```sql
-- 1. Lock draw row and join prize snapshot cleanly
SELECT
  d.bib_number_snapshot,
  d.participant_name_snapshot,
  d.category_snapshot,
  COALESCE(NULLIF(d.prize_name_snapshot, ''), p.name) AS resolved_prize_name,
  COALESCE(NULLIF(d.prize_tier_snapshot, ''), p.prize_tier) AS resolved_prize_tier,
  d.draw_status,
  COALESCE(d.call_status, 'pending_call') AS call_status
FROM draws d
JOIN prizes p ON d.prize_id = p.id
WHERE d.id = ?
FOR UPDATE;
-- Verify draw_status == 'confirmed' and call_status != 'skipped'

-- 2. Verify no existing receipt for draw_id (also enforced by UNIQUE KEY uq_receipts_draw)
SELECT COUNT(*) FROM prize_receipts WHERE draw_id = ? FOR UPDATE;
-- Reject 409 Conflict if > 0

-- 3. Ensure sequence row exists and lock it atomically
INSERT IGNORE INTO receipt_sequences (seq_key, next_val, updated_at) VALUES (?, 0, UTC_TIMESTAMP(6));
SELECT next_val FROM receipt_sequences WHERE seq_key = ? FOR UPDATE;

-- Compute next_seq = current_next_val + 1
UPDATE receipt_sequences SET next_val = ?, updated_at = UTC_TIMESTAMP(6) WHERE seq_key = ?;
-- Format receipt_number = format!("{}-{:04}", seq_key, next_seq)  // e.g. "REC-2026-0002"

-- 4. Insert prize_receipts + update draws.receipt_status / receipt_id / version + insert audit_logs
INSERT INTO prize_receipts (...) VALUES (...);
UPDATE draws SET receipt_status = ?, receipt_id = ?, version = version + 1, updated_at = ? WHERE id = ?;
INSERT INTO audit_logs (...) VALUES (...);

COMMIT;
```
- **Why Row-Locked `receipt_sequences` Beats `AUTO_INCREMENT` Here:**
  - If validation fails after reading/incrementing (or `ROLLBACK` triggers), InnoDB **rolls back** the `receipt_sequences.next_val` update automatically — producing strictly contiguous `REC-2026-0001`, `0002`, `0003` receipt numbers with zero skipped numbers AND zero concurrency duplicates!
- **Snapshot Fidelity Note:** Notice Step 1 reads `COALESCE(NULLIF(d.prize_name_snapshot, ''), p.name)` so even if a Super Admin edited a prize catalog name before receipt issuance, the generated receipt prints the prize won at draw time!

---

### E. `set_stage_state(payload_json)` Atomic Revision Increment

#### Existing Risk
In current [db.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/db.rs#L2516-L2541), `set_stage_state` runs `SELECT revision FROM stage_state` then `prev_rev + 1` in a separate `INSERT ... ON CONFLICT DO UPDATE`.

#### Safe MySQL InnoDB Transaction Design
```sql
START TRANSACTION;

INSERT INTO stage_state (id, payload_json, revision, updated_at)
VALUES ('current', ?, 1, UTC_TIMESTAMP(6))
ON DUPLICATE KEY UPDATE
  payload_json = VALUES(payload_json),
  revision = stage_state.revision + 1,
  updated_at = VALUES(updated_at);

SELECT revision, updated_at
FROM stage_state
WHERE id = 'current';

COMMIT;
```
- **Guarantees:**
  - Single-statement atomic `revision = stage_state.revision + 1` under InnoDB primary-key exclusive lock — two concurrent `POST /api/stage/state` calls NEVER produce duplicate revisions or overwrite an unseen increment cleanly without advancing `revision`.
  - Reads back exact committed `(revision, updated_at)` inside the transaction before returning to Axum to broadcast `stage.state_updated`.
  - Payload size stays safely below `max_allowed_packet` (`>= 64M` for 318 KB+ JSON).

---

## 4. `idempotency_keys` & Authentication Session Atomicity

1. **Idempotency Replay (`check_idempotency` / `store_idempotency`):**
   - `INSERT IGNORE INTO idempotency_keys (\`key\`, method, path, actor, status_code, response_json, created_at) VALUES (...)` ensures duplicate concurrent retries with the same `X-Idempotency-Key` header never crash with `1062`.
   - Scheduled cleanup query inside the background maintenance loop deletes keys older than 24 hours:
     ```sql
     DELETE FROM idempotency_keys WHERE created_at < DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 24 HOUR) LIMIT 500;
     ```
2. **Auth Session Validation (`is_session_valid`, `revoke_user_sessions`, `change_own_password`):**
   - `change_own_password` and `admin_reset_user_password` wrap user password hash update + `token_version = token_version + 1` + `user_sessions` `revoked_at = UTC_TIMESTAMP(6)` inside a single InnoDB transaction so no token issued before rotation can slip through in a window between updates.
