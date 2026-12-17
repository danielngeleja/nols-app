-- Admin controls for collection referrals (docs/SALES_DISTRIBUTION.md, Collection referrals).
-- Additive only. Referral earning stays off until an admin switches it on.

ALTER TABLE `SystemSetting`
  ADD COLUMN `salesReferralsEnabled` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `salesReferralMonthlyCap` DECIMAL(12, 2) NOT NULL DEFAULT 300000.00,
  ADD COLUMN `salesReferralsChangedAt` DATETIME(3) NULL,
  ADD COLUMN `salesReferralsChangedById` INTEGER NULL,
  ADD COLUMN `salesReferralsReason` VARCHAR(300) NULL;

CREATE TABLE `sales_pick_block` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `propertyId` INTEGER NOT NULL,
  `reason` VARCHAR(300) NOT NULL,
  `blockedById` INTEGER NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `sales_pick_block_propertyId_key` (`propertyId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
