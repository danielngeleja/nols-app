-- Goals and Route, phase 3 (docs/GOALS_AND_ROUTE.md section 6).
--
-- company_milestone   a named point on the route, met only by a seal when its
--                     evidence rule (JSON of a fixed shape) is true
--
-- Additive: one new table, nothing existing changes, no backfill. Valid on
-- MySQL 8 (staging) and MariaDB 11.8 (prod).

CREATE TABLE `company_milestone` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `ref` VARCHAR(24) NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `rule` JSON NOT NULL,
    `status` VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
    `metMonth` VARCHAR(7) NULL,
    `metAt` DATETIME(3) NULL,
    `retiredAt` DATETIME(3) NULL,
    `retiredReason` VARCHAR(300) NULL,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `company_milestone_ref_key`(`ref`),
    INDEX `company_milestone_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
