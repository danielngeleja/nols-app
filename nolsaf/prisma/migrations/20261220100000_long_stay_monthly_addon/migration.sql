-- Monthly add-on: nightly and monthly on one listing, one calendar
-- (docs/LONG_STAY_RENTALS.md section 16).
--
-- long_stay_listing.kind              HOME (today's LONG_STAY homes) | ADDON
-- long_stay_listing.addonStatus       ADDON review state, NULL for HOME
-- long_stay_listing.addonNote         admin reason on reject or pause
-- long_stay_listing.addonReviewedAt
-- long_stay_listing.roomCode          roomsSpec option let monthly (NULL = whole place)
-- long_stay_listing.maxLeases         rooms of that option let at the same time
-- long_stay_listing.turnoverDays      days kept free after a lease ends
-- long_stay_listing.monthlyPriority   nightly bookings at most 60 days ahead
-- tenancy.roomCode                    option the lease occupies (add-on only)
-- propertyavailabilityblock.tenancyId the lease that owns a LONG_STAY hold
--
-- Additive. Every existing long_stay_listing row becomes kind HOME, so live
-- long stays behave exactly as before. Valid on MySQL 8 (staging) and
-- MariaDB 11.8 (prod).

ALTER TABLE `long_stay_listing`
  ADD COLUMN `kind` VARCHAR(8) NOT NULL DEFAULT 'HOME',
  ADD COLUMN `addonStatus` VARCHAR(10) NULL,
  ADD COLUMN `addonNote` VARCHAR(300) NULL,
  ADD COLUMN `addonReviewedAt` DATETIME(3) NULL,
  ADD COLUMN `roomCode` VARCHAR(60) NULL,
  ADD COLUMN `maxLeases` INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN `turnoverDays` INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN `monthlyPriority` BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX `long_stay_listing_kind_addonStatus_idx` ON `long_stay_listing`(`kind`, `addonStatus`);

ALTER TABLE `tenancy`
  ADD COLUMN `roomCode` VARCHAR(60) NULL;

ALTER TABLE `propertyavailabilityblock`
  ADD COLUMN `tenancyId` INTEGER NULL;

CREATE UNIQUE INDEX `propertyavailabilityblock_tenancyId_key` ON `propertyavailabilityblock`(`tenancyId`);

ALTER TABLE `propertyavailabilityblock` ADD CONSTRAINT `propertyavailabilityblock_tenancyId_fkey` FOREIGN KEY (`tenancyId`) REFERENCES `tenancy`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
