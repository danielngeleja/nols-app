import { test } from "node:test";
import assert from "node:assert/strict";
import { getDriverGateState } from "./driverGate.ts";

const approvedDriver = { role: "DRIVER", kycStatus: "APPROVED_KYC" };

test("approved driver enters the dashboard without a second profile or document gate", () => {
  assert.equal(getDriverGateState(approvedDriver), "ok");
  assert.equal(getDriverGateState({ ...approvedDriver, documents: [], paymentVerified: false }), "ok");
});

test("pending, rejected, suspended, and terminated drivers remain gated", () => {
  assert.equal(getDriverGateState({ ...approvedDriver, kycStatus: "PENDING_KYC" }), "pending_kyc");
  assert.equal(getDriverGateState({ ...approvedDriver, kycStatus: "PENDING_KYC", kycNote: "Update details" }), "action_required");
  assert.equal(getDriverGateState({ ...approvedDriver, kycStatus: "REJECTED_KYC" }), "rejected");
  assert.equal(getDriverGateState({ ...approvedDriver, suspendedAt: "2026-11-03T00:00:00Z" }), "suspended");
  assert.equal(getDriverGateState({ ...approvedDriver, isDisabled: true }), "terminated");
});
