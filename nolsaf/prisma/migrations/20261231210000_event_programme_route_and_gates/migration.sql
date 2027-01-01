-- Sponsored event programmes, phases 4 and 5 (docs/SPONSORED_EVENTS_STRATEGY.md):
-- what NoLSAF notices about a joined place (its payout route and its rooms),
-- and the phones that scan tickets. Three new tables; nothing existing changes.
CREATE TABLE `event_programme_watch` (
  `joinId` INTEGER NOT NULL,
  `failingSince` DATETIME(3) NULL,
  `outages` INTEGER NOT NULL DEFAULT 0,
  `retryAt` DATETIME(3) NULL,
  `told` VARCHAR(40) NULL,
  `routeEndedAt` DATETIME(3) NULL,
  `routeEndReason` VARCHAR(20) NULL,
  `roomsShort` INTEGER NOT NULL DEFAULT 0,
  `roomsShortAt` DATETIME(3) NULL,
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`joinId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `event_gate` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `programmeId` INTEGER NOT NULL,
  `name` VARCHAR(60) NOT NULL,
  `keyHash` CHAR(64) NOT NULL,
  `endsAt` DATETIME(3) NOT NULL,
  `closedAt` DATETIME(3) NULL,
  `lastSeenAt` DATETIME(3) NULL,
  `clashes` INTEGER NOT NULL DEFAULT 0,
  `createdById` INTEGER NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `event_gate_keyHash_key` (`keyHash`),
  INDEX `event_gate_programmeId_idx` (`programmeId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `event_entry_scan` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `entryId` INTEGER NOT NULL,
  `programmeId` INTEGER NOT NULL,
  `gateId` INTEGER NOT NULL,
  `scannedAt` DATETIME(3) NOT NULL,
  `receivedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `event_entry_scan_entryId_key` (`entryId`),
  INDEX `event_entry_scan_programmeId_scannedAt_idx` (`programmeId`, `scannedAt`),
  INDEX `event_entry_scan_gateId_idx` (`gateId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
