-- LOCALHOST ONLY. Never run on staging or production; they get the whole migration.
-- Brings event tables made from the first copy of 20261223180000_sales_event_stays
-- up to its final form. Events already written are kept: each keeps its place as its first city.

-- Stops here, changing nothing, unless the first copy is what this database has.
SELECT `region`, `place`, `radiusKm` FROM `sales_event` LIMIT 0;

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

INSERT INTO `sales_event_place` (`eventId`, `slug`, `country`, `region`, `venue`, `latitude`, `longitude`, `radiusKm`)
SELECT `id`, LEFT(LOWER(REPLACE(TRIM(`region`), ' ', '-')), 60), 'TZ', `region`, `place`, `latitude`, `longitude`, `radiusKm` FROM `sales_event`;

ALTER TABLE `sales_event_stay` ADD COLUMN `placeId` INTEGER NULL AFTER `id`;
UPDATE `sales_event_stay` s JOIN `sales_event_place` p ON p.`eventId` = s.`eventId` SET s.`placeId` = p.`id`;
ALTER TABLE `sales_event_stay`
  DROP INDEX `sales_event_stay_eventId_propertyId_key`,
  DROP COLUMN `eventId`,
  MODIFY COLUMN `placeId` INTEGER NOT NULL,
  ADD UNIQUE INDEX `sales_event_stay_placeId_propertyId_key` (`placeId`, `propertyId`);

ALTER TABLE `sales_event_open` ADD COLUMN `placeId` INTEGER NULL AFTER `propertyId`;
ALTER TABLE `sales_event_booking` ADD COLUMN `placeId` INTEGER NULL AFTER `propertyId`;

ALTER TABLE `sales_event`
  MODIFY COLUMN `startsOn` DATE NULL,
  MODIFY COLUMN `endsOn` DATE NULL,
  ADD COLUMN `expected` VARCHAR(60) NULL AFTER `endsOn`,
  DROP COLUMN `region`,
  DROP COLUMN `place`,
  DROP COLUMN `latitude`,
  DROP COLUMN `longitude`,
  DROP COLUMN `radiusKm`;

-- The database now matches the final file, so Prisma's record of it does too.
UPDATE `_prisma_migrations` SET `checksum` = '47bdf1a5687befd0e700902c4dd35c645db360e30318b345e22a24fa53a8485d' WHERE `migration_name` = '20261223180000_sales_event_stays';
