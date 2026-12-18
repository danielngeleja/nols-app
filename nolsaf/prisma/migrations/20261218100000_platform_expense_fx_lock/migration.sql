-- Lock the TZS value of every expense when it is recorded.
--
-- platform_expense holds bills in TZS and USD. Until now a USD bill was turned
-- into TZS with TODAY's rate wherever it was summed (margin, coverage), and left
-- out of the Expenses totals altogether, so screens disagreed and a closed
-- month's margin moved whenever the rate changed.
--
-- Same shape as 20260811230100_add_fx_rate_snapshot:
--   fxTzsPerUnit  TZS per 1 unit of the bill's currency, chosen when recorded
--                 (prefilled with the rate in force, set to the bank's rate)
--   fxCapturedAt  when that rate was locked
--   tzsAmount     amount x fxTzsPerUnit, the figure every total uses
--
-- Additive and nullable. TZS rows are backfilled exactly (rate 1). Historical
-- USD rows are deliberately left NULL rather than back-dated with today's rate,
-- which would invent history: reports keep using the live rate for them, flag
-- them, and an admin can lock each one's actual rate once (audited).
-- Plain ALTER/UPDATE, valid on MySQL 8 (staging) and MariaDB 11.8 (prod).

ALTER TABLE `platform_expense`
  ADD COLUMN `fxTzsPerUnit` DECIMAL(18, 6) NULL
    COMMENT 'TZS per 1 unit of currency, locked when recorded. NULL = not locked yet, report with live rate.',
  ADD COLUMN `fxCapturedAt` DATETIME(3) NULL
    COMMENT 'When fxTzsPerUnit was locked.',
  ADD COLUMN `tzsAmount` DECIMAL(14, 2) NULL
    COMMENT 'amount x fxTzsPerUnit. NULL until the rate is locked.';

UPDATE `platform_expense`
  SET `fxTzsPerUnit` = 1.000000, `fxCapturedAt` = `createdAt`, `tzsAmount` = `amount`
  WHERE `currency` = 'TZS' AND `fxTzsPerUnit` IS NULL;
