-- Anonymous portfolio traffic and booking reporting. No existing rows change.
CREATE TABLE `sales_portfolio_visit` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `token` VARCHAR(32) NOT NULL,
  `partnerId` INTEGER NOT NULL,
  `source` VARCHAR(24) NULL,
  `openCount` INTEGER NOT NULL DEFAULT 1,
  `firstOpenedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `lastOpenedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `sales_portfolio_visit_token_key` (`token`),
  INDEX `sales_portfolio_visit_partnerId_firstOpenedAt_idx` (`partnerId`, `firstOpenedAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sales_portfolio_open` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `visitId` INTEGER NOT NULL,
  `partnerId` INTEGER NOT NULL,
  `source` VARCHAR(24) NULL,
  `openedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `sales_portfolio_open_partnerId_openedAt_idx` (`partnerId`, `openedAt`),
  INDEX `sales_portfolio_open_visitId_idx` (`visitId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sales_portfolio_property_open` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `visitId` INTEGER NOT NULL,
  `partnerId` INTEGER NOT NULL,
  `propertyId` INTEGER NOT NULL,
  `openedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `sales_portfolio_property_open_visitId_propertyId_idx` (`visitId`, `propertyId`),
  INDEX `sales_portfolio_property_open_partnerId_propertyId_openedAt_idx` (`partnerId`, `propertyId`, `openedAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sales_portfolio_booking` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `bookingId` INTEGER NOT NULL,
  `visitId` INTEGER NOT NULL,
  `partnerId` INTEGER NOT NULL,
  `propertyId` INTEGER NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `sales_portfolio_booking_bookingId_key` (`bookingId`),
  INDEX `sales_portfolio_booking_partnerId_createdAt_idx` (`partnerId`, `createdAt`),
  INDEX `sales_portfolio_booking_partnerId_propertyId_createdAt_idx` (`partnerId`, `propertyId`, `createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sales_portfolio_tenancy` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `tenancyId` INTEGER NOT NULL,
  `visitId` INTEGER NOT NULL,
  `partnerId` INTEGER NOT NULL,
  `propertyId` INTEGER NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `sales_portfolio_tenancy_tenancyId_key` (`tenancyId`),
  INDEX `sales_portfolio_tenancy_partnerId_createdAt_idx` (`partnerId`, `createdAt`),
  INDEX `sales_portfolio_tenancy_partnerId_propertyId_createdAt_idx` (`partnerId`, `propertyId`, `createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
