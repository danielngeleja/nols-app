-- Newsletter sending: one issue the team writes, and one row for each
-- confirmed subscriber it goes to. Two new tables; no existing table is changed.
CREATE TABLE `newsletter_issue` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `reference` VARCHAR(40) NOT NULL,
  `subject` VARCHAR(120) NOT NULL,
  `body` TEXT NOT NULL,
  `photoUrl` VARCHAR(500) NULL,
  `button` VARCHAR(10) NULL,
  `state` VARCHAR(10) NOT NULL,
  `sendAt` DATETIME(3) NOT NULL,
  `expected` INTEGER NOT NULL,
  `createdById` INTEGER NOT NULL,
  `proofHash` CHAR(64) NULL,
  `proofUntil` DATETIME(3) NULL,
  `confirmedAt` DATETIME(3) NULL,
  `confirmedBy` VARCHAR(10) NULL,
  `cursorId` INTEGER NOT NULL DEFAULT 0,
  `listedAt` DATETIME(3) NULL,
  `startedAt` DATETIME(3) NULL,
  `finishedAt` DATETIME(3) NULL,
  `stoppedById` INTEGER NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `newsletter_issue_reference_key`(`reference`),
  INDEX `newsletter_issue_state_sendAt_idx`(`state`, `sendAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `newsletter_delivery` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `issueId` INTEGER NOT NULL,
  `subscriberId` INTEGER NOT NULL,
  `state` VARCHAR(10) NOT NULL,
  `reason` VARCHAR(20) NULL,
  `error` VARCHAR(300) NULL,
  `sentAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `newsletter_delivery_issueId_subscriberId_key`(`issueId`, `subscriberId`),
  INDEX `newsletter_delivery_state_id_idx`(`state`, `id`),
  INDEX `newsletter_delivery_sentAt_idx`(`sentAt`),
  INDEX `newsletter_delivery_subscriberId_idx`(`subscriberId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `newsletter_delivery` ADD CONSTRAINT `newsletter_delivery_issueId_fkey`
  FOREIGN KEY (`issueId`) REFERENCES `newsletter_issue`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `newsletter_delivery` ADD CONSTRAINT `newsletter_delivery_subscriberId_fkey`
  FOREIGN KEY (`subscriberId`) REFERENCES `newsletter_subscribers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
