-- Messages to users: one message the team sends to whole groups of users, in
-- the app and by SMS, and one row for each person it goes to. Two new tables;
-- no existing table is changed.
CREATE TABLE `user_message` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `reference` VARCHAR(40) NOT NULL,
  `kind` VARCHAR(10) NOT NULL,
  `title` VARCHAR(120) NOT NULL,
  `body` VARCHAR(1000) NOT NULL,
  `smsText` VARCHAR(320) NULL,
  `inApp` BOOLEAN NOT NULL,
  `groups` VARCHAR(80) NOT NULL,
  `region` VARCHAR(120) NULL,
  `activeDays` INTEGER NULL,
  `state` VARCHAR(10) NOT NULL,
  `sendAt` DATETIME(3) NOT NULL,
  `expected` INTEGER NOT NULL,
  `expectedSms` INTEGER NOT NULL,
  `createdById` INTEGER NOT NULL,
  `proofHash` CHAR(64) NULL,
  `proofUntil` DATETIME(3) NULL,
  `confirmedAt` DATETIME(3) NULL,
  `confirmedBy` VARCHAR(10) NULL,
  `cursorId` INTEGER NOT NULL DEFAULT 0,
  `listedAt` DATETIME(3) NULL,
  `startedAt` DATETIME(3) NULL,
  `finishedAt` DATETIME(3) NULL,
  `stoppedById` INTEGER NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `user_message_reference_key`(`reference`),
  INDEX `user_message_state_sendAt_idx`(`state`, `sendAt`),
  INDEX `user_message_createdAt_idx`(`createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `user_message_recipient` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `messageId` INTEGER NOT NULL,
  `userId` INTEGER NOT NULL,
  `userGroup` VARCHAR(10) NOT NULL,
  `inApp` BOOLEAN NOT NULL,
  `phone` VARCHAR(24) NULL,
  `sms` VARCHAR(10) NOT NULL,
  `reason` VARCHAR(20) NULL,
  `error` VARCHAR(300) NULL,
  `stopCode` VARCHAR(16) NULL,
  `providerId` VARCHAR(160) NULL,
  `sentAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `user_message_recipient_stopCode_key`(`stopCode`),
  UNIQUE INDEX `user_message_recipient_messageId_userId_key`(`messageId`, `userId`),
  INDEX `user_message_recipient_messageId_phone_idx`(`messageId`, `phone`),
  INDEX `user_message_recipient_sms_id_idx`(`sms`, `id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `user_message_recipient` ADD CONSTRAINT `user_message_recipient_messageId_fkey`
  FOREIGN KEY (`messageId`) REFERENCES `user_message`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
