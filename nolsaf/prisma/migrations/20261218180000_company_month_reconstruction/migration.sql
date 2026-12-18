-- Goals and Route, reconstructed history (docs/GOALS_AND_ROUTE.md section 15,
-- decision 4 in section 17).
--
-- company_month_reconstruction   a past month rebuilt from today's books, only
--                                for months before the first real seal, so
--                                forecasts and accuracy can start at launch.
--                                Built once, never changed, always labelled
--                                reconstructed.
--
-- Additive: one new table, nothing existing changes, no backfill. Valid on
-- MySQL 8 (staging) and MariaDB 11.8 (prod).

CREATE TABLE `company_month_reconstruction` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `month` VARCHAR(7) NOT NULL,
    `figures` JSON NOT NULL,
    `hash` CHAR(64) NOT NULL,
    `reason` VARCHAR(300) NOT NULL,
    `builtById` INTEGER NULL,
    `builtAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `company_month_reconstruction_month_key`(`month`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
