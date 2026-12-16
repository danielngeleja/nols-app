import { expect, it } from "vitest";
import { customerRecordReference } from "./customerBookingReference.js";
import { operatorNotificationShortcut } from "./operatorNotificationShortcut.js";
it("opens the exact submitted traveller or attachment in the booking workspace", () => {
  expect(operatorNotificationShortcut({ notificationKind: "agent_traveller_roster_updated", tourBookingId: 9, memberId: "person-2" })).toMatchObject({ kind: "booking", reference: customerRecordReference("tour", 9), section: "travellers", memberId: "person-2" });
  expect(operatorNotificationShortcut({ notificationKind: "agent_traveller_roster_updated", tourBookingId: 9, documentId: "file-2" })?.documentId).toBe("file-2");
});
it("keeps cases and advance claims attached to their real identifiers", () => {
  expect(operatorNotificationShortcut({ kind: "SUBMITTED", tourBookingId: 9, caseId: 12 }, "cancellation")).toMatchObject({ kind: "booking", section: "cases", caseId: 12 });
  expect(operatorNotificationShortcut({ notificationKind: "agent_advance_approved", tourBookingId: 9, advanceId: 21 })).toMatchObject({ kind: "claim", tourBookingId: 9, advanceId: 21, claimKind: "advance" });
});
it("routes agreement, security and packages to their own native destinations", () => {
  expect(operatorNotificationShortcut({ notificationKind: "agent_contract_ready" })).toMatchObject({ kind: "workspace", section: "agreement" });
  expect(operatorNotificationShortcut({ notificationKind: "agent_new_sign_in" })).toMatchObject({ kind: "workspace", section: "security", securityMode: "logins" });
  expect(operatorNotificationShortcut({ notificationKind: "agent_package_approved", packageId: "package-1" })).toMatchObject({ kind: "workspace", section: "packages", packageKey: "package-1" });
});
it("keeps verification document decisions on their canonical document ID", () => {
  expect(operatorNotificationShortcut({ notificationKind: "agent_document_approved", documentId: 88 })).toMatchObject({ kind: "workspace", section: "documents", companyDocumentId: 88 });
});
it("rejects contradictory booking identifiers and owner or retired-assignment shortcuts", () => {
  expect(operatorNotificationShortcut({ notificationKind: "agent_tour_booking_paid", tourBookingId: 9, tourBookingRef: customerRecordReference("tour", 10) })).toBeNull();
  for (const notificationKind of ["property_approved", "owner_payout_disbursed", "nrms_agent_booking_request", "agent_assignment_assigned"]) expect(operatorNotificationShortcut({ notificationKind, tourBookingId: 9 })).toBeNull();
});
