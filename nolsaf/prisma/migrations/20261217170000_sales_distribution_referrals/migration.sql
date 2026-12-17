-- Collection referral earnings (docs/SALES_DISTRIBUTION.md section 9).
-- Additive only. Earning stays off until SALES_DISTRIBUTION_REFERRALS_ENABLED=true.

-- The referral rate lives on the contract and is snapshotted on each earning.
ALTER TABLE `sales_partner_contract`
  ADD COLUMN `distributionReferralRate` DECIMAL(5, 2) NOT NULL DEFAULT 15.00;

-- Earnings held for an admin decision (the part above the monthly cap).
ALTER TABLE `sales_commission`
  ADD COLUMN `heldForReviewAt` DATETIME(3) NULL,
  ADD COLUMN `heldReason` VARCHAR(300) NULL;

-- NoLSAF picks a partner added to their collection.
ALTER TABLE `sales_portfolio_item`
  ADD COLUMN `added` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `addedAt` DATETIME(3) NULL;

CREATE INDEX `sales_portfolio_item_partnerId_added_idx` ON `sales_portfolio_item`(`partnerId`, `added`);
