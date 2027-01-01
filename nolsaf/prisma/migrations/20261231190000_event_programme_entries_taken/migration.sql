-- How many entries of a sponsored event are sold or held now. One new column,
-- after 20261231180000 had already been applied without it. No data is changed.
ALTER TABLE `event_programme`
  ADD COLUMN `entriesTaken` INTEGER NOT NULL DEFAULT 0;
