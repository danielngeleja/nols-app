-- A landlord may choose half a month's rent or a fixed whole-TZS deposit.
-- Existing whole-month choices keep their value; NULL means rent-based pricing.
ALTER TABLE `long_stay_listing`
  MODIFY COLUMN `securityDepositMonths` DOUBLE NOT NULL DEFAULT 0,
  ADD COLUMN `securityDepositAmount` INTEGER NULL;
