-- An event says for itself whether it is an ordinary one or a programme
-- (docs/SPONSORED_EVENTS_STRATEGY.md, section 7). A programme lists only the
-- places that joined it. It is set when owners can first join, and never goes back.
ALTER TABLE `sales_event` ADD COLUMN `kind` VARCHAR(10) NOT NULL DEFAULT 'ORDINARY';

-- Programmes that already opened joining. Ones still being planned stay ordinary events.
UPDATE `sales_event` SET `kind` = 'PROGRAMME'
WHERE `id` IN (SELECT `eventId` FROM `event_programme` WHERE `joiningAt` IS NOT NULL);

-- Nothing else can ever be written here.
ALTER TABLE `sales_event` ADD CONSTRAINT `sales_event_kind_check` CHECK (`kind` IN ('ORDINARY', 'PROGRAMME'));
