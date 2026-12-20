-- Security Centre S3 (docs/SECURITY_CENTRE_SPEC.md, M4). Additive only:
-- one new table, nothing existing changes. Written for both MariaDB 11.8
-- (production) and MySQL 8 (staging).
--
-- Prepared 2026-12-19. Apply only with Daniel's approval, in a release window,
-- together with M3 and the code that reads this table. Before it exists,
-- sign-in reads it as "no controls" and the Centre refuses the actions that
-- need it.

CREATE TABLE `security_account_control` (
  `userId` INTEGER NOT NULL,
  `forceResetAt` DATETIME(3) NULL,
  `forceResetFrom` CHAR(64) NULL,
  `forceResetById` INTEGER NULL,
  `stepUpUntil` DATETIME(3) NULL,
  `stepUpSource` VARCHAR(40) NULL,
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `security_account_control_forceResetAt_idx`(`forceResetAt`),
  INDEX `security_account_control_stepUpUntil_idx`(`stepUpUntil`),
  PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
