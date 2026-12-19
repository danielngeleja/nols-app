-- Security Centre S4 (docs/SECURITY_CENTRE_SPEC.md, M2): tamper-evident audit
-- chain. Additive only: three nullable columns and one unique index on
-- `auditlog`, and three new tables. No existing row changes; the chain starts
-- at deploy and older rows stay unchained. Written for both MariaDB 11.8
-- (production) and MySQL 8 (staging).
--
-- Prepared 2026-12-19. Apply only with Daniel's approval, in a release window.
-- The nullable columns are an instant change on both engines. The unique index
-- reads the whole table once: check the `auditlog` row count first and run it
-- outside busy hours. Until this is applied the chain worker does nothing.

ALTER TABLE `auditlog`
  ADD COLUMN `chainSeq` BIGINT NULL,
  ADD COLUMN `rowHash` CHAR(64) NULL,
  ADD COLUMN `prevHash` CHAR(64) NULL;

CREATE UNIQUE INDEX `auditlog_chain_unique` ON `auditlog`(`retentionClass`, `chainSeq`);

CREATE TABLE `audit_chain_head` (
  `chainClass` VARCHAR(20) NOT NULL,
  `seq` BIGINT NOT NULL DEFAULT 0,
  `headHash` CHAR(64) NOT NULL,
  `lastAuditId` BIGINT NOT NULL DEFAULT 0,
  `startAuditId` BIGINT NOT NULL DEFAULT 0,
  `verifiedSeq` BIGINT NULL,
  `verifiedAt` DATETIME(3) NULL,
  `brokenSeq` BIGINT NULL,
  `brokenReason` VARCHAR(200) NULL,
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  PRIMARY KEY (`chainClass`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `audit_chain_checkpoint` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `chainClass` VARCHAR(20) NOT NULL,
  `fromSeq` BIGINT NOT NULL,
  `toSeq` BIGINT NOT NULL,
  `firstPrevHash` CHAR(64) NOT NULL,
  `lastHash` CHAR(64) NOT NULL,
  `maxCreatedAt` DATETIME(3) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `audit_chain_checkpoint_chainClass_fromSeq_idx`(`chainClass`, `fromSeq`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `audit_chain_anchor` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `anchorDate` CHAR(10) NOT NULL,
  `digest` CHAR(64) NOT NULL,
  `payload` JSON NOT NULL,
  `s3Key` VARCHAR(200) NULL,
  `emailedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  UNIQUE INDEX `audit_chain_anchor_anchorDate_key`(`anchorDate`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
