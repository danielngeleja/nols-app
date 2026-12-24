-- The event a group stay request is for, so the owners who may offer are the
-- ones near its venue. One new table; nothing existing is changed.
CREATE TABLE `group_booking_event` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `groupBookingId` INTEGER NOT NULL,
  `eventId` INTEGER NOT NULL,
  `placeId` INTEGER NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `group_booking_event_groupBookingId_key` (`groupBookingId`),
  INDEX `group_booking_event_eventId_idx` (`eventId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
