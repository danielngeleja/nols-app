-- S6 E2: bind a privileged session to the device it signed in from.
-- Additive. Runs on MariaDB 11.8 (prod) and MySQL 8 (staging).
ALTER TABLE `session`
  ADD COLUMN `bindIpPrefix` VARCHAR(64) NULL,
  ADD COLUMN `bindUaHash`   CHAR(64)    NULL,
  ADD COLUMN `movedAt`      DATETIME(3) NULL;
