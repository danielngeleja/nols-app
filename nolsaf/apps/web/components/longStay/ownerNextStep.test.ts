import test from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error The native Node test runner requires the extension.
import { ownerNextStep } from "./ownerNextStep.ts";

test("owner queue moves work to the next responsible party", () => {
  assert.equal(ownerNextStep({ status: "OFFERED" }).who, "You");
  assert.equal(ownerNextStep({ status: "ACCEPTED" }).tab, "agreement");
  assert.equal(ownerNextStep({ status: "ACCEPTED", leaseSigned: { landlord: true } }).who, "Tenant");
  assert.equal(ownerNextStep({ status: "AWAITING_PAYMENT" }).tab, "money");
  assert.equal(ownerNextStep({ status: "MOVE_IN", landlordMoveInConfirmed: false }).who, "You");
  assert.equal(ownerNextStep({ status: "MOVE_IN", landlordMoveInConfirmed: true }).who, "Tenant");
  assert.equal(ownerNextStep({ status: "DISPUTED" }).who, "NoLSAF");
  assert.deepEqual(ownerNextStep({ status: "DISPUTED", replyBy: "2026-12-24T09:00:00Z" }), { who: "You", text: "Answer the reported problem", tab: "handover", deadline: "2026-12-24T09:00:00Z" });
});

test("move-out is actionable on or after the end date", () => {
  const booking = { status: "ENDING", endDate: "2027-02-03" };
  assert.equal(ownerNextStep(booking, "2027-02-02").who, "Scheduled");
  assert.equal(ownerNextStep(booking, "2027-02-03").who, "You");
  assert.equal(ownerNextStep({ ...booking, status: "ENDED" }, "2027-02-04").who, "Complete");
});
