-- Admin controls for tours in partner collections and per-line referral
-- switches (docs/SALES_DISTRIBUTION.md, Admin controls). Additive only.
-- Every line starts ON, so applying this changes nothing until an admin acts;
-- the single switch (salesReferralsEnabled) still turns all earning off.

ALTER TABLE `systemsetting`
  ADD COLUMN `salesReferralStaysOn` BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN `salesReferralLongStayOn` BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN `salesReferralToursOn` BOOLEAN NOT NULL DEFAULT true;

-- A tour package, or a whole operator (packageId = ''), NoLSAF keeps out of
-- every partner's collection.
CREATE TABLE `sales_tour_block` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `operatorAgentId` INTEGER NOT NULL,
  `packageId` VARCHAR(120) NOT NULL DEFAULT '',
  `reason` VARCHAR(300) NOT NULL,
  `blockedById` INTEGER NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `sales_tour_block_operatorAgentId_packageId_key` (`operatorAgentId`, `packageId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
