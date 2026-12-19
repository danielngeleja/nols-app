-- Security Centre S2 (docs/SECURITY_CENTRE_SPEC.md, M3). Additive only:
-- three new tables, nothing existing changes. Written for both MariaDB 11.8
-- (production) and MySQL 8 (staging).
--
-- Prepared 2026-12-19. Apply only with Daniel's approval, in a release window,
-- together with the code that reads these tables.

CREATE TABLE `security_incident` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `ref` VARCHAR(40) NOT NULL,
  `ruleKey` VARCHAR(40) NOT NULL,
  `severity` VARCHAR(4) NOT NULL,
  `subjectType` VARCHAR(20) NOT NULL,
  `subjectKey` VARCHAR(128) NOT NULL,
  `subjectLabel` VARCHAR(191) NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'OPEN',
  `openKey` VARCHAR(191) NULL,
  `firstSeenAt` DATETIME(3) NOT NULL,
  `lastSeenAt` DATETIME(3) NOT NULL,
  `eventCount` INTEGER NOT NULL DEFAULT 1,
  `evidence` JSON NULL,
  `autoResponse` JSON NULL,
  `acknowledgedById` INTEGER NULL,
  `acknowledgedAt` DATETIME(3) NULL,
  `resolvedById` INTEGER NULL,
  `resolvedAt` DATETIME(3) NULL,
  `resolution` VARCHAR(20) NULL,
  `note` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `security_incident_ref_key` (`ref`),
  UNIQUE INDEX `security_incident_openKey_key` (`openKey`),
  INDEX `security_incident_status_severity_lastSeenAt_idx` (`status`, `severity`, `lastSeenAt`),
  INDEX `security_incident_ruleKey_firstSeenAt_idx` (`ruleKey`, `firstSeenAt`),
  INDEX `security_incident_subjectType_subjectKey_idx` (`subjectType`, `subjectKey`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `security_rule_config` (
  `ruleKey` VARCHAR(40) NOT NULL,
  `mode` VARCHAR(10) NOT NULL,
  `thresholds` JSON NULL,
  `updatedById` INTEGER NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`ruleKey`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `security_tripwire` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `kind` VARCHAR(20) NOT NULL,
  `valueHash` CHAR(64) NOT NULL,
  `label` VARCHAR(120) NOT NULL,
  `active` BOOLEAN NOT NULL DEFAULT true,
  `hitCount` INTEGER NOT NULL DEFAULT 0,
  `lastHitAt` DATETIME(3) NULL,
  `createdById` INTEGER NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `security_tripwire_valueHash_key` (`valueHash`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
