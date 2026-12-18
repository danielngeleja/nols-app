-- Goals and Route, phase 1 (docs/GOALS_AND_ROUTE.md).
--
-- company_goal           a company goal on one catalogue metric
-- company_goal_version   its targets; append only, the newest is in force
-- company_declared_fact  facts the platform cannot see (cash, valuation
--                        multiple), entered with evidence; append only
-- company_month_seal     the frozen record of a closed EAT month, with a hash
--
-- Additive: four new tables, nothing existing changes, no backfill. Plain
-- CREATE TABLE, valid on MySQL 8 (staging) and MariaDB 11.8 (prod).

CREATE TABLE `company_goal` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `ref` VARCHAR(24) NOT NULL,
    `metricKey` VARCHAR(60) NOT NULL,
    `direction` VARCHAR(10) NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `why` VARCHAR(300) NULL,
    `ownerId` INTEGER NULL,
    `parentId` INTEGER NULL,
    `baselineValue` DECIMAL(22, 4) NULL,
    `baselineMonth` VARCHAR(7) NULL,
    `status` VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
    `resultMonth` VARCHAR(7) NULL,
    `retiredAt` DATETIME(3) NULL,
    `retiredReason` VARCHAR(300) NULL,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `company_goal_ref_key`(`ref`),
    INDEX `company_goal_status_idx`(`status`),
    INDEX `company_goal_parentId_idx`(`parentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `company_goal_version` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `goalId` INTEGER NOT NULL,
    `target` DECIMAL(22, 4) NOT NULL,
    `deadlineMonth` VARCHAR(7) NOT NULL,
    `reason` VARCHAR(300) NOT NULL,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `company_goal_version_goalId_createdAt_idx`(`goalId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `company_declared_fact` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `kind` VARCHAR(30) NOT NULL,
    `value` DECIMAL(22, 4) NULL,
    `valueLow` DECIMAL(22, 4) NULL,
    `valueHigh` DECIMAL(22, 4) NULL,
    `asOf` DATETIME(3) NOT NULL,
    `evidence` VARCHAR(200) NOT NULL,
    `reason` VARCHAR(300) NOT NULL,
    `recordedById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `company_declared_fact_kind_asOf_idx`(`kind`, `asOf`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `company_month_seal` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `month` VARCHAR(7) NOT NULL,
    `snapshot` JSON NOT NULL,
    `hash` CHAR(64) NOT NULL,
    `reason` VARCHAR(300) NOT NULL,
    `sealedById` INTEGER NULL,
    `sealedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `company_month_seal_month_key`(`month`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
