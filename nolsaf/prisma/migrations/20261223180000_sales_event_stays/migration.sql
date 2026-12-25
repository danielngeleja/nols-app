-- Event stay pages (docs/SALES_DISTRIBUTION.md, Event stays). New tables only, no existing rows change.
CREATE TABLE `sales_event` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `publicKey` VARCHAR(20) NOT NULL,
  `slug` VARCHAR(90) NOT NULL,
  `status` VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  `name` VARCHAR(120) NOT NULL,
  `startsOn` DATE NULL,
  `endsOn` DATE NULL,
  `expected` VARCHAR(60) NULL,
  `story` VARCHAR(600) NULL,
  `officialUrl` VARCHAR(300) NULL,
  `sharerRatePercent` DECIMAL(5, 2) NULL,
  `proposedByPartnerId` INTEGER NULL,
  `proposalNote` VARCHAR(300) NULL,
  `decisionReason` VARCHAR(300) NULL,
  `updatedById` INTEGER NULL,
  `liveAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `sales_event_publicKey_key` (`publicKey`),
  UNIQUE INDEX `sales_event_slug_key` (`slug`),
  INDEX `sales_event_status_endsOn_idx` (`status`, `endsOn`),
  INDEX `sales_event_proposedByPartnerId_createdAt_idx` (`proposedByPartnerId`, `createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sales_event_place` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `eventId` INTEGER NOT NULL,
  `slug` VARCHAR(60) NOT NULL,
  `country` VARCHAR(2) NOT NULL,
  `region` VARCHAR(80) NOT NULL,
  `venue` VARCHAR(160) NULL,
  `latitude` DECIMAL(10, 6) NULL,
  `longitude` DECIMAL(10, 6) NULL,
  `radiusKm` INTEGER NOT NULL DEFAULT 15,
  `days` JSON NULL,
  `sortOrder` INTEGER NOT NULL DEFAULT 0,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `sales_event_place_eventId_slug_key` (`eventId`, `slug`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sales_event_stay` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `placeId` INTEGER NOT NULL,
  `propertyId` INTEGER NOT NULL,
  `choice` VARCHAR(12) NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `sales_event_stay_placeId_propertyId_key` (`placeId`, `propertyId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sales_event_open` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `eventId` INTEGER NOT NULL,
  `visitId` INTEGER NOT NULL,
  `partnerId` INTEGER NOT NULL,
  `propertyId` INTEGER NULL,
  `placeId` INTEGER NULL,
  `source` VARCHAR(24) NULL,
  `openedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `sales_event_open_visitId_openedAt_idx` (`visitId`, `openedAt`),
  INDEX `sales_event_open_eventId_partnerId_idx` (`eventId`, `partnerId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sales_event_booking` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `bookingId` INTEGER NOT NULL,
  `eventId` INTEGER NOT NULL,
  `visitId` INTEGER NOT NULL,
  `partnerId` INTEGER NOT NULL,
  `propertyId` INTEGER NOT NULL,
  `placeId` INTEGER NULL,
  `sharerRatePercent` DECIMAL(5, 2) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `sales_event_booking_bookingId_key` (`bookingId`),
  INDEX `sales_event_booking_eventId_partnerId_idx` (`eventId`, `partnerId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
