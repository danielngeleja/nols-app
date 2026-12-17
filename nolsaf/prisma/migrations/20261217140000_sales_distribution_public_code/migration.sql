ALTER TABLE `sales_partner_profile`
  ADD COLUMN `distributionCode` VARCHAR(24) NULL,
  ADD UNIQUE INDEX `sales_partner_profile_distributionCode_key` (`distributionCode`);
