import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/apiClient", () => ({ apiRequest: vi.fn() }));
import { apiRequest } from "../lib/apiClient";
import { driverStanding, fetchDriverStanding } from "./driverStanding";

describe("the live driver check", () => {
  it("asks the public driver check with the code", () => {
    void fetchDriverStanding("NLS-D-1-AB");
    expect(apiRequest).toHaveBeenCalledWith("/api/public/driver-verification/NLS-D-1-AB");
  });

  it("calls a driver approved only when NoLSAF says so", () => {
    expect(driverStanding({ ok: true, driver: { status: "ACTIVE", reason: null } })).toBe("approved");
    expect(driverStanding({ ok: true, driver: { status: "NOT_ACTIVE", reason: "LICENCE_REVIEW" } })).toBe("review");
    expect(driverStanding({ ok: true, driver: { status: "NOT_ACTIVE", reason: null } })).toBe("stopped");
    expect(driverStanding({ ok: false })).toBe("unknown");
    expect(driverStanding({ ok: true, driver: {} })).toBe("unknown");
  });
});
