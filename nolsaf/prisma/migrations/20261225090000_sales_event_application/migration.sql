-- What a sales partner tells NoLSAF about an event they suggest: who runs it,
-- the proof, and the guests it brings. One new table; nothing existing is changed.
CREATE TABLE `sales_event_application` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `eventId` INTEGER NOT NULL,
  `kind` VARCHAR(16) NOT NULL,
  `organiser` VARCHAR(120) NOT NULL,
  `organiserContact` VARCHAR(160) NOT NULL,
  `proofKind` VARCHAR(12) NOT NULL,
  `proofUrl` VARCHAR(300) NULL,
  `proofFileId` VARCHAR(255) NULL,
  `tie` VARCHAR(12) NOT NULL,
  `crowd` VARCHAR(12) NOT NULL,
  `guestsFrom` VARCHAR(12) NOT NULL,
  `nights` INTEGER NOT NULL,
  `ownStays` VARCHAR(8) NOT NULL,
  `ownStaysNear` INTEGER NOT NULL DEFAULT 0,
  `sharePlan` VARCHAR(300) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `sales_event_application_eventId_key` (`eventId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
