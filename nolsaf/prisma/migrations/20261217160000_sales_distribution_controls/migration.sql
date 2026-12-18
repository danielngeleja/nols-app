-- Partner collection controls, admin pause and per-property curation.
-- Additive only: existing collections stay on and unchanged.
ALTER TABLE `sales_partner_profile`
  ADD COLUMN `distributionEnabled` BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN `distributionNameStyle` VARCHAR(10) NOT NULL DEFAULT 'FULL',
  ADD COLUMN `distributionNote` VARCHAR(280) NULL,
  ADD COLUMN `distributionPausedAt` DATETIME(3) NULL,
  ADD COLUMN `distributionPauseReason` VARCHAR(300) NULL;

CREATE TABLE `sales_portfolio_item` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `partnerId` INTEGER NOT NULL,
  `propertyId` INTEGER NOT NULL,
  `pinned` BOOLEAN NOT NULL DEFAULT false,
  `hidden` BOOLEAN NOT NULL DEFAULT false,
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `sales_portfolio_item_partnerId_propertyId_key` (`partnerId`, `propertyId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
