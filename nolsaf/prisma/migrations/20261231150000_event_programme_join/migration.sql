-- Sponsored event programmes, phase 2 (docs/SPONSORED_EVENTS_STRATEGY.md): the
-- signed sponsor contract, and owners who join. Three new tables, and new empty
-- columns on two programme tables from 20261231120000. No booking, invoice or
-- payout table is changed.
ALTER TABLE `event_programme`
  ADD COLUMN `joinBy` DATE NULL,
  ADD COLUMN `joiningAt` DATETIME(3) NULL;

ALTER TABLE `event_programme_sponsor`
  ADD COLUMN `contractEndsOn` DATE NULL,
  ADD COLUMN `contractFile` VARCHAR(400) NULL,
  ADD COLUMN `contractSha256` CHAR(64) NULL,
  ADD COLUMN `signedById` INTEGER NULL;

CREATE TABLE `event_programme_agreement` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `programmeId` INTEGER NOT NULL,
  `propertyId` INTEGER NOT NULL,
  `ownerId` INTEGER NOT NULL,
  `version` INTEGER NOT NULL,
  `body` TEXT NOT NULL,
  `bodySha256` CHAR(64) NOT NULL,
  `confirmedBy` VARCHAR(10) NOT NULL,
  `acceptedAt` DATETIME(3) NOT NULL,
  INDEX `event_programme_agreement_programmeId_propertyId_idx` (`programmeId`, `propertyId`),
  INDEX `event_programme_agreement_ownerId_idx` (`ownerId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `event_programme_property` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `programmeId` INTEGER NOT NULL,
  `placeId` INTEGER NOT NULL,
  `propertyId` INTEGER NOT NULL,
  `ownerId` INTEGER NOT NULL,
  `state` VARCHAR(8) NOT NULL,
  `percent` DECIMAL(5, 2) NOT NULL,
  `rooms` INTEGER NOT NULL,
  `prices` JSON NOT NULL,
  `firstNight` DATE NOT NULL,
  `lastNight` DATE NOT NULL,
  `provider` VARCHAR(20) NOT NULL,
  `payoutAccountId` INTEGER NOT NULL,
  `routeStartsOn` DATE NOT NULL,
  `routeEndsOn` DATE NOT NULL,
  `agreementId` INTEGER NOT NULL,
  `joinedAt` DATETIME(3) NOT NULL,
  `endedAt` DATETIME(3) NULL,
  `endReason` VARCHAR(300) NULL,
  `endedById` INTEGER NULL,
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `event_programme_property_programmeId_propertyId_key` (`programmeId`, `propertyId`),
  INDEX `event_programme_property_propertyId_state_idx` (`propertyId`, `state`),
  INDEX `event_programme_property_ownerId_idx` (`ownerId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `event_programme_challenge` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `reference` VARCHAR(40) NOT NULL,
  `userId` INTEGER NOT NULL,
  `programmeId` INTEGER NOT NULL,
  `propertyId` INTEGER NOT NULL,
  `choice` JSON NOT NULL,
  `bodySha256` CHAR(64) NOT NULL,
  `codeHash` VARCHAR(128) NOT NULL,
  `channel` VARCHAR(10) NOT NULL,
  `attempts` INTEGER NOT NULL DEFAULT 0,
  `expiresAt` DATETIME(3) NOT NULL,
  `usedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `event_programme_challenge_reference_key` (`reference`),
  INDEX `event_programme_challenge_userId_createdAt_idx` (`userId`, `createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
