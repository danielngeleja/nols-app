-- CreateTable
CREATE TABLE `booking_relocation` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `bookingId` INTEGER NOT NULL,
    `invoiceId` INTEGER NOT NULL,
    `fromPropertyId` INTEGER NOT NULL,
    `fromOwnerId` INTEGER NOT NULL,
    `fromTitle` VARCHAR(200) NOT NULL,
    `fromRoomCode` VARCHAR(60) NULL,
    `bookingVersion` DATETIME(3) NOT NULL,
    `paid` DECIMAL(12, 2) NOT NULL,
    `reason` VARCHAR(500) NOT NULL,
    `status` ENUM('INVESTIGATING', 'SEARCHING', 'AWAITING_OWNER', 'AWAITING_GUEST', 'READY', 'RELOCATED', 'REFUND_REQUIRED', 'CLOSED') NOT NULL DEFAULT 'INVESTIGATING',
    `active` BOOLEAN NULL DEFAULT true,
    `revision` INTEGER NOT NULL DEFAULT 0,
    `openedBy` INTEGER NOT NULL,
    `closedBy` INTEGER NULL,
    `resolution` VARCHAR(500) NULL,
    `closedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `booking_relocation_status_updatedAt_idx`(`status`, `updatedAt`),
    INDEX `booking_relocation_fromOwnerId_createdAt_idx`(`fromOwnerId`, `createdAt`),
    UNIQUE INDEX `booking_relocation_bookingId_active_key`(`bookingId`, `active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `booking_relocation_offer` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `relocationId` INTEGER NOT NULL,
    `propertyId` INTEGER NOT NULL,
    `ownerId` INTEGER NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `roomCode` VARCHAR(60) NULL,
    `distanceKm` DECIMAL(9, 3) NULL,
    `guests` INTEGER NOT NULL,
    `children` INTEGER NOT NULL,
    `radius` INTEGER NOT NULL,
    `listTotal` DECIMAL(12, 2) NOT NULL,
    `ownerNet` DECIMAL(12, 2) NOT NULL,
    `status` ENUM('PENDING', 'OWNER_DECLINED', 'OWNER_ACCEPTED', 'GUEST_DECLINED', 'ACCEPTED', 'WITHDRAWN', 'CONFIRMED') NOT NULL DEFAULT 'PENDING',
    `createdBy` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `ownerNote` VARCHAR(500) NULL,
    `ownerRecordedBy` INTEGER NULL,
    `ownerRespondedAt` DATETIME(3) NULL,
    `guestNote` VARCHAR(500) NULL,
    `guestRecordedBy` INTEGER NULL,
    `guestRespondedAt` DATETIME(3) NULL,

    INDEX `booking_relocation_offer_relocationId_status_idx`(`relocationId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `owner_refusal` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `relocationId` INTEGER NOT NULL,
    `ownerId` INTEGER NOT NULL,
    `propertyId` INTEGER NOT NULL,
    `report` VARCHAR(500) NOT NULL,
    `finding` ENUM('REPORTED', 'JUSTIFIED', 'UNJUSTIFIED', 'DISMISSED') NOT NULL DEFAULT 'REPORTED',
    `reportedBy` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `reviewNote` VARCHAR(500) NULL,
    `reviewedBy` INTEGER NULL,
    `reviewedAt` DATETIME(3) NULL,

    UNIQUE INDEX `owner_refusal_relocationId_key`(`relocationId`),
    INDEX `owner_refusal_ownerId_finding_createdAt_idx`(`ownerId`, `finding`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `relocation_settlement` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `relocationId` INTEGER NOT NULL,
    `offerId` INTEGER NOT NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'TZS',
    `paid` DECIMAL(12, 2) NOT NULL,
    `listTotal` DECIMAL(12, 2) NOT NULL,
    `difference` DECIMAL(12, 2) NOT NULL,
    `agreedTotal` DECIMAL(12, 2) NOT NULL,
    `estimatedOwnerNet` DECIMAL(12, 2) NOT NULL,
    `guestDue` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `compensation` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `recovery` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `recordedBy` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `reconciliationNote` VARCHAR(500) NULL,
    `reconciledAt` DATETIME(3) NULL,
    `reconciledBy` INTEGER NULL,

    UNIQUE INDEX `relocation_settlement_relocationId_key`(`relocationId`),
    UNIQUE INDEX `relocation_settlement_offerId_key`(`offerId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `booking_relocation` ADD CONSTRAINT `booking_relocation_bookingId_fkey` FOREIGN KEY (`bookingId`) REFERENCES `booking`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `booking_relocation` ADD CONSTRAINT `booking_relocation_invoiceId_fkey` FOREIGN KEY (`invoiceId`) REFERENCES `invoice`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `booking_relocation` ADD CONSTRAINT `booking_relocation_fromPropertyId_fkey` FOREIGN KEY (`fromPropertyId`) REFERENCES `property`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `booking_relocation` ADD CONSTRAINT `booking_relocation_fromOwnerId_fkey` FOREIGN KEY (`fromOwnerId`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `booking_relocation_offer` ADD CONSTRAINT `booking_relocation_offer_relocationId_fkey` FOREIGN KEY (`relocationId`) REFERENCES `booking_relocation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `booking_relocation_offer` ADD CONSTRAINT `booking_relocation_offer_propertyId_fkey` FOREIGN KEY (`propertyId`) REFERENCES `property`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `booking_relocation_offer` ADD CONSTRAINT `booking_relocation_offer_ownerId_fkey` FOREIGN KEY (`ownerId`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `owner_refusal` ADD CONSTRAINT `owner_refusal_relocationId_fkey` FOREIGN KEY (`relocationId`) REFERENCES `booking_relocation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `owner_refusal` ADD CONSTRAINT `owner_refusal_ownerId_fkey` FOREIGN KEY (`ownerId`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `owner_refusal` ADD CONSTRAINT `owner_refusal_propertyId_fkey` FOREIGN KEY (`propertyId`) REFERENCES `property`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `relocation_settlement` ADD CONSTRAINT `relocation_settlement_relocationId_fkey` FOREIGN KEY (`relocationId`) REFERENCES `booking_relocation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `relocation_settlement` ADD CONSTRAINT `relocation_settlement_offerId_fkey` FOREIGN KEY (`offerId`) REFERENCES `booking_relocation_offer`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
