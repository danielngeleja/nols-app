ALTER TABLE tenancy
  ADD COLUMN settlementTzs DECIMAL(14,0) NULL,
  ADD COLUMN settlementReference VARCHAR(120) NULL,
  ADD COLUMN settlementVerifiedAt DATETIME(3) NULL,
  ADD COLUMN settlementVerifiedBy INTEGER NULL,
  ADD COLUMN payoutSentTzs DECIMAL(12,0) NULL,
  ADD UNIQUE INDEX tenancy_settlementReference_key (settlementReference);
