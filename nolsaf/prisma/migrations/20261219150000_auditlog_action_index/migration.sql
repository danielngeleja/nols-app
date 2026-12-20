-- Security Centre S1 (docs/SECURITY_CENTRE_SPEC.md, A3 / M1). Additive only.
-- Security detection reads audit rows by action over a time window
-- ("failed logins in the last 10 minutes"). auditlog had no index on action,
-- so those reads scan the table.
--
-- InnoDB builds a secondary index in place without blocking writes on both
-- MariaDB 11.8 (prod) and MySQL 8 (staging). On a large table it still takes
-- time: check the row count first and run it in the release window.

CREATE INDEX `auditlog_action_createdAt_idx` ON `auditlog`(`action`, `createdAt`);
