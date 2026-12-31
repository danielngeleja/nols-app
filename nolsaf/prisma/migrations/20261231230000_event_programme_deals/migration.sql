-- Sponsored event programmes: what each sponsor pays, in steps, and what NoLSAF
-- gives to the community (docs/SPONSORED_EVENTS_STRATEGY.md, section 13).
-- Three new tables; nothing existing changes.
CREATE TABLE `event_programme_deal` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `programmeId` INTEGER NOT NULL,
  `role` VARCHAR(8) NULL,
  `name` VARCHAR(80) NOT NULL,
  `cash` DECIMAL(14, 2) NOT NULL DEFAULT 0,
  `goods` DECIMAL(14, 2) NOT NULL DEFAULT 0,
  `goodsWhat` VARCHAR(200) NULL,
  `logoUrl` VARCHAR(500) NULL,
  `signedOn` DATE NULL,
  `contractFile` VARCHAR(400) NULL,
  `contractSha256` CHAR(64) NULL,
  `signedById` INTEGER NULL,
  `endedAt` DATETIME(3) NULL,
  `endReason` VARCHAR(300) NULL,
  `createdById` INTEGER NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `event_programme_deal_programmeId_role_key` (`programmeId`, `role`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `event_deal_step` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `dealId` INTEGER NOT NULL,
  `programmeId` INTEGER NOT NULL,
  `label` VARCHAR(80) NOT NULL,
  `amount` DECIMAL(14, 2) NOT NULL,
  `dueOn` DATE NOT NULL,
  `receivedOn` DATE NULL,
  `reference` VARCHAR(100) NULL,
  `referenceKey` VARCHAR(100) NULL,
  `recordedById` INTEGER NULL,
  `recordedAt` DATETIME(3) NULL,
  `voidedAt` DATETIME(3) NULL,
  `voidReason` VARCHAR(300) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `event_deal_step_referenceKey_key` (`referenceKey`),
  INDEX `event_deal_step_dealId_idx` (`dealId`),
  INDEX `event_deal_step_programmeId_receivedOn_idx` (`programmeId`, `receivedOn`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `event_community_gift` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `programmeId` INTEGER NOT NULL,
  `source` VARCHAR(8) NOT NULL,
  `organisation` VARCHAR(120) NOT NULL,
  `purpose` VARCHAR(160) NOT NULL,
  `amount` DECIMAL(14, 2) NOT NULL,
  `givenOn` DATE NOT NULL,
  `reference` VARCHAR(100) NOT NULL,
  `referenceKey` VARCHAR(100) NULL,
  `receiptFile` VARCHAR(400) NULL,
  `receiptSha256` CHAR(64) NOT NULL,
  `expenseId` INTEGER NULL,
  `recordedById` INTEGER NOT NULL,
  `voidedAt` DATETIME(3) NULL,
  `voidReason` VARCHAR(300) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `event_community_gift_referenceKey_key` (`referenceKey`),
  INDEX `event_community_gift_programmeId_idx` (`programmeId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
