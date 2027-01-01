-- Visit steps: the pages a person who allowed analytics opened, kept 30 days,
-- and the daily totals that stay after that. Two new tables; no existing table
-- is changed.
CREATE TABLE `visit_step` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `visit` CHAR(32) NOT NULL,
  `userId` INTEGER NULL,
  `role` VARCHAR(12) NOT NULL,
  `step` VARCHAR(12) NOT NULL,
  `subject` VARCHAR(80) NULL,
  `device` VARCHAR(10) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `visit_step_visit_id_idx`(`visit`, `id`),
  INDEX `visit_step_userId_id_idx`(`userId`, `id`),
  INDEX `visit_step_createdAt_idx`(`createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `visit_day_total` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `day` DATE NOT NULL,
  `reached` INTEGER NOT NULL,
  `visits` INTEGER NOT NULL,
  UNIQUE INDEX `visit_day_total_day_reached_key`(`day`, `reached`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
