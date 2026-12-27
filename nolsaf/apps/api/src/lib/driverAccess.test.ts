import { describe, expect, it } from "vitest";
import { getProtectedDriverAccessDenial } from "./driverAccess.js";

const approved = { id: 7, role: "DRIVER", kycStatus: "APPROVED_KYC" };

describe("protected driver access", () => {
  it("opens protected features for an approved driver without a second license metadata check", () => {
    expect(getProtectedDriverAccessDenial(approved)).toBeNull();
  });

  it("keeps pending, rejected, and suspended drivers blocked", () => {
    expect(getProtectedDriverAccessDenial({ ...approved, kycStatus: "PENDING_KYC" })?.code).toBe("DRIVER_KYC_PENDING");
    expect(getProtectedDriverAccessDenial({ ...approved, kycStatus: "REJECTED_KYC" })?.code).toBe("DRIVER_KYC_REJECTED");
    expect(getProtectedDriverAccessDenial({ ...approved, suspendedAt: new Date() })?.code).toBe("ACCOUNT_SUSPENDED");
    expect(getProtectedDriverAccessDenial({ ...approved, isDisabled: true })?.code).toBe("ACCOUNT_SUSPENDED");
  });
});
