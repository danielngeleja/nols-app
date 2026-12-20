-- Monthly add-on: every unit type of a listing can be let by the month, each
-- with its own monthly count and rent (docs/LONG_STAY_RENTALS.md 16.14).
-- Additive and nullable: an add-on without it keeps its one roomCode, read as
-- a single unit type, so no backfill is needed.
-- Runs on MySQL 8 (staging) and MariaDB 11.8 (prod).
ALTER TABLE `long_stay_listing`
  ADD COLUMN `addonRooms` JSON NULL;
