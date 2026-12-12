import { describe, expect, it } from "vitest";
import { formatPayoutDocumentDate, invoicePresentation } from "./format";

describe("invoice presentation", () => {
  it.each([
    ["DRAFT", "Draft", "muted", 0],
    ["REQUESTED", "Submitted", "warning", 1],
    ["SUBMITTED", "Submitted", "warning", 1],
    ["VERIFIED", "Verified", "primary", 2],
    ["APPROVED", "Approved", "primary", 3],
    ["PROCESSING", "Sending", "warning", 3],
    ["PAID", "Paid", "primary", 4],
    ["REJECTED", "Rejected", "danger", null],
    ["CANCELLED", "Cancelled", "muted", null],
    [null, "Status unavailable", "muted", null],
  ])("maps %s to its correct label and progress", (raw, label, tone, step) => {
    expect(invoicePresentation(raw)).toMatchObject({ label, tone, step });
  });

  it("formats timestamps in East Africa Time and omits missing dates", () => {
    expect(formatPayoutDocumentDate("2026-12-09T22:06:00Z")).toBe("10 Dec 2026 · 01:06 EAT");
    expect(formatPayoutDocumentDate("2026-12-09T22:06:00Z", false)).toBe("10 Dec 2026");
    expect(formatPayoutDocumentDate(null)).toBeNull();
    expect(formatPayoutDocumentDate("not a date")).toBeNull();
  });
});
