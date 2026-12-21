ALTER TABLE long_stay_inspection
  ADD COLUMN followUpOfId INTEGER NULL,
  ADD INDEX long_stay_inspection_followUpOfId_idx (followUpOfId),
  ADD CONSTRAINT long_stay_inspection_followUpOfId_fkey FOREIGN KEY (followUpOfId)
    REFERENCES long_stay_inspection(id) ON DELETE SET NULL ON UPDATE NO ACTION;

CREATE TABLE long_stay_inspection_correction (
  id INTEGER NOT NULL AUTO_INCREMENT,
  inspectionId INTEGER NOT NULL,
  ownerId INTEGER NOT NULL,
  note VARCHAR(1500) NOT NULL,
  photos JSON NOT NULL,
  createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  INDEX long_stay_inspection_correction_inspectionId_createdAt_idx (inspectionId, createdAt),
  CONSTRAINT long_stay_inspection_correction_inspectionId_fkey FOREIGN KEY (inspectionId)
    REFERENCES long_stay_inspection(id) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
