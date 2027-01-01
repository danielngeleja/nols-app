-- Sponsored event programmes, phase 3 (docs/SPONSORED_EVENTS_STRATEGY.md):
-- selling a stay and entries in one payment. Two new tables, and new empty
-- columns on event_programme from 20261231120000. No booking, invoice or payout
-- table is changed: entry money is kept beside the booking, never inside it.
ALTER TABLE `event_programme`
  ADD COLUMN `permitsFile` VARCHAR(400) NULL,
  ADD COLUMN `permitsSha256` CHAR(64) NULL,
  ADD COLUMN `permitsAt` DATETIME(3) NULL,
  ADD COLUMN `permitsById` INTEGER NULL,
  ADD COLUMN `sellingAt` DATETIME(3) NULL,
  ADD COLUMN `calledOffAt` DATETIME(3) NULL,
  ADD COLUMN `calledOffReason` VARCHAR(300) NULL;

CREATE TABLE `event_order` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `publicKey` VARCHAR(40) NOT NULL,
  `programmeId` INTEGER NOT NULL,
  `bookingId` INTEGER NOT NULL,
  `propertyId` INTEGER NOT NULL,
  `state` VARCHAR(8) NOT NULL,
  `entries` INTEGER NOT NULL,
  `entryFee` DECIMAL(12, 2) NOT NULL,
  `entryAmount` DECIMAL(12, 2) NOT NULL,
  `eventNights` INTEGER NOT NULL,
  `percent` DECIMAL(5, 2) NOT NULL,
  `stayNet` DECIMAL(12, 2) NOT NULL,
  `contribution` DECIMAL(12, 2) NOT NULL,
  `ownerNet` DECIMAL(12, 2) NOT NULL,
  `contributionTo` VARCHAR(8) NOT NULL,
  `organiserKind` VARCHAR(8) NOT NULL,
  `heldUntil` DATETIME(3) NOT NULL,
  `paidAt` DATETIME(3) NULL,
  `toldAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `event_order_publicKey_key` (`publicKey`),
  UNIQUE INDEX `event_order_bookingId_key` (`bookingId`),
  INDEX `event_order_programmeId_state_heldUntil_idx` (`programmeId`, `state`, `heldUntil`),
  INDEX `event_order_state_heldUntil_idx` (`state`, `heldUntil`),
  INDEX `event_order_propertyId_idx` (`propertyId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `event_entry` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(20) NOT NULL,
  `orderId` INTEGER NOT NULL,
  `programmeId` INTEGER NOT NULL,
  `state` VARCHAR(8) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `phone` VARCHAR(20) NOT NULL,
  `emergencyPhone` VARCHAR(20) NOT NULL,
  `shirt` VARCHAR(4) NOT NULL,
  `fee` DECIMAL(12, 2) NOT NULL,
  `nameChangedAt` DATETIME(3) NULL,
  `refundReason` VARCHAR(12) NULL,
  `refundAskedAt` DATETIME(3) NULL,
  `refundedAt` DATETIME(3) NULL,
  `refundReference` VARCHAR(80) NULL,
  `refundedById` INTEGER NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `event_entry_code_key` (`code`),
  INDEX `event_entry_orderId_idx` (`orderId`),
  INDEX `event_entry_programmeId_state_idx` (`programmeId`, `state`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
