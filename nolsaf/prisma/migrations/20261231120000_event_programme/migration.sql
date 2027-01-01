-- Sponsored event programmes, phase 1 (docs/SPONSORED_EVENTS_STRATEGY.md): the
-- programme and its settings, the sponsors NoLSAF is talking to, and the owners
-- who say they want to host. Three new tables; nothing existing is changed and
-- no money is kept here.
CREATE TABLE `event_programme` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `publicKey` VARCHAR(20) NOT NULL,
  `eventId` INTEGER NOT NULL,
  `title` VARCHAR(120) NOT NULL,
  `status` VARCHAR(16) NOT NULL DEFAULT 'PREPARING',
  `settings` JSON NULL,
  `invitedAt` DATETIME(3) NULL,
  `updatedById` INTEGER NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `event_programme_publicKey_key` (`publicKey`),
  UNIQUE INDEX `event_programme_eventId_key` (`eventId`),
  INDEX `event_programme_status_idx` (`status`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `event_programme_sponsor` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `programmeId` INTEGER NOT NULL,
  `name` VARCHAR(80) NOT NULL,
  `role` VARCHAR(8) NOT NULL,
  `provider` VARCHAR(20) NULL,
  `signedOn` DATE NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `event_programme_sponsor_programmeId_role_key` (`programmeId`, `role`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `event_programme_interest` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `programmeId` INTEGER NOT NULL,
  `placeId` INTEGER NOT NULL,
  `propertyId` INTEGER NOT NULL,
  `ownerId` INTEGER NOT NULL,
  `state` VARCHAR(12) NOT NULL,
  `rooms` INTEGER NULL,
  `percent` DECIMAL(5, 2) NULL,
  `invitedAt` DATETIME(3) NULL,
  `answeredAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `event_programme_interest_programmeId_propertyId_key` (`programmeId`, `propertyId`),
  INDEX `event_programme_interest_programmeId_state_idx` (`programmeId`, `state`),
  INDEX `event_programme_interest_ownerId_idx` (`ownerId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
