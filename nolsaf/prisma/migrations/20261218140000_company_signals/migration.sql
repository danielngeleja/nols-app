-- Goals and Route, phase 2 (docs/GOALS_AND_ROUTE.md section 8).
--
-- company_signal_ack                      an admin's note on a risk signal; append only
-- systemsetting.companySignalThresholds   the signal thresholds; NULL uses the code defaults
--
-- Additive: one new table and one nullable column, no backfill. Valid on
-- MySQL 8 (staging) and MariaDB 11.8 (prod).

CREATE TABLE `company_signal_ack` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `signalKey` VARCHAR(60) NOT NULL,
    `month` VARCHAR(7) NOT NULL,
    `note` VARCHAR(300) NOT NULL,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `company_signal_ack_signalKey_month_idx`(`signalKey`, `month`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `systemsetting` ADD COLUMN `companySignalThresholds` JSON NULL;
