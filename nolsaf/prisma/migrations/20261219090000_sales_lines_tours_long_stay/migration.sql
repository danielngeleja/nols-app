-- Sales distribution: lines of business, tours in collections, long-stay picks
-- (docs/SALES_DISTRIBUTION.md, Lines of business and Tours).
--
-- sales_partner_profile.salesLines   STAYS, LONG_STAY, TOURS the partner sells.
--                                    Every partner keeps STAYS and LONG_STAY
--                                    (what they sell today); partners holding
--                                    the Agency Desk also get TOURS, since they
--                                    already send clients to tours.
-- sales_portfolio_tour               operator packages in a partner's collection
-- sales_portfolio_tour_open          tour opens from a collection (reporting)
-- sales_portfolio_tour_booking       tours booked from a collection
--
-- Long-stay picks need no table: they use sales_portfolio_item.
-- Additive. Valid on MySQL 8 (staging) and MariaDB 11.8 (prod).

ALTER TABLE `sales_partner_profile`
  ADD COLUMN `salesLines` VARCHAR(60) NOT NULL DEFAULT 'STAYS,LONG_STAY';

UPDATE `sales_partner_profile` p
SET p.`salesLines` = 'STAYS,LONG_STAY,TOURS'
WHERE EXISTS (
  SELECT 1 FROM `sales_partner_capability` c
  WHERE c.`salesPartnerId` = p.`id`
    AND c.`capability` = 'AGENCY'
    AND c.`status` IN ('PENDING_ACCEPTANCE', 'ACTIVE', 'SUSPENDED')
);

CREATE TABLE `sales_portfolio_tour` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `partnerId` INTEGER NOT NULL,
  `operatorAgentId` INTEGER NOT NULL,
  `packageId` VARCHAR(120) NOT NULL,
  `addedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `sales_portfolio_tour_partnerId_operatorAgentId_packageId_key` (`partnerId`, `operatorAgentId`, `packageId`),
  INDEX `sales_portfolio_tour_operatorAgentId_idx` (`operatorAgentId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sales_portfolio_tour_open` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `visitId` INTEGER NOT NULL,
  `partnerId` INTEGER NOT NULL,
  `operatorAgentId` INTEGER NOT NULL,
  `packageId` VARCHAR(120) NOT NULL,
  `openedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `sales_portfolio_tour_open_visitId_operatorAgentId_idx` (`visitId`, `operatorAgentId`),
  INDEX `sales_portfolio_tour_open_partnerId_openedAt_idx` (`partnerId`, `openedAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sales_portfolio_tour_booking` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `tourBookingId` INTEGER NOT NULL,
  `visitId` INTEGER NOT NULL,
  `partnerId` INTEGER NOT NULL,
  `operatorAgentId` INTEGER NOT NULL,
  `packageId` VARCHAR(120) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `sales_portfolio_tour_booking_tourBookingId_key` (`tourBookingId`),
  INDEX `sales_portfolio_tour_booking_partnerId_createdAt_idx` (`partnerId`, `createdAt`),
  INDEX `sales_portfolio_tour_booking_operatorAgentId_createdAt_idx` (`operatorAgentId`, `createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
