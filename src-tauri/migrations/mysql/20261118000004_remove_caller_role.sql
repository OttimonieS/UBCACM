-- Consolidate Caller workflow into Operator Control Room (v5)
-- Removes standalone calling_officer role / caller account and their sessions.

DELETE FROM user_sessions
WHERE user_id IN (
  SELECT id FROM users WHERE role = 'calling_officer' OR username = 'caller'
);

DELETE FROM users
WHERE role = 'calling_officer' OR username = 'caller';

INSERT IGNORE INTO schema_migrations (version, name, applied_at) VALUES
  (5, 'remove_caller_role_v5', UTC_TIMESTAMP(6));
