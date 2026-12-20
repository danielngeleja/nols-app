-- Property location lock: once an admin verifies the GPS pin is the real place,
-- the coordinates are locked against owner, Sales Partner and support edits.
-- Additive and nullable: existing listings stay unlocked until an admin verifies them.
-- Runs on MySQL 8 (staging) and MariaDB 11.8 (prod).
ALTER TABLE `property`
  ADD COLUMN `locationVerifiedAt` DATETIME(3) NULL,
  ADD COLUMN `locationVerifiedById` INTEGER NULL;
