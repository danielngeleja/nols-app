import { expect, it } from "vitest";
import { operatorNoticeDestination } from "./operatorNotificationLinks";
it("keeps the server's exact traveller, document and case targets inside the app", () => {
  const reference = "tr_abcdefghijklmnopqrstuv";
  expect(operatorNoticeDestination({ operatorShortcut: { kind: "booking", reference, section: "travellers", memberId: "person-2", label: "Review submission", needsAction: true } })).toMatchObject({ nativeBooking: { reference, section: "travellers", memberId: "person-2" }, needsAction: true });
  expect(operatorNoticeDestination({ operatorShortcut: { kind: "booking", reference, section: "cases", caseId: 12 } })?.nativeBooking?.caseId).toBe(12);
});
it("rejects malformed targets, explicit unsupported shortcuts and injected owner paths", () => {
  for (const operatorShortcut of [{ kind: "booking", reference: "../owner" }, { kind: "web", href: "/owner/properties/7" }, { kind: "web", href: "/account/agent/../../owner" }, { kind: "web", href: "https://evil.test/account/agent/profile" }, { kind: "workspace", section: "properties" }]) expect(operatorNoticeDestination({ operatorShortcut })).toBeNull();
  expect(operatorNoticeDestination({ operatorShortcut: null, notificationKind: "agent_tour_booking_paid", tourBookingId: 9 })).toBeNull();
});
it("opens real advance claim IDs and dedicated native agreement and package screens", () => {
  expect(operatorNoticeDestination({ operatorShortcut: { kind: "claim", claimKind: "advance", tourBookingId: 9, advanceId: 21 } })?.nativeClaim).toMatchObject({ kind: "advance", tourBookingId: 9, advanceId: 21 });
  expect(operatorNoticeDestination({ operatorShortcut: { kind: "workspace", section: "agreement" } })?.nativeWorkspace?.section).toBe("agreement");
  expect(operatorNoticeDestination({ operatorShortcut: { kind: "workspace", section: "packages", packageKey: "package-1" } })?.nativeWorkspace).toEqual({ section: "packages", packageKey: "package-1" });
});
it("supports protected legacy numeric booking lookup without reviving retired assignment links", () => {
  expect(operatorNoticeDestination({ notificationKind: "agent_tour_booking_paid", tourBookingId: 9 })?.nativeBooking).toEqual({ bookingId: 9, section: "tasks" });
  expect(operatorNoticeDestination({ notificationKind: "agent_assignment_assigned", tourBookingId: 9 })).toBeNull();
});

it("preserves exact security modes and verification document identifiers", () => {
  expect(operatorNoticeDestination({ operatorShortcut: { kind: "workspace", section: "security", securityMode: "logins" } })?.nativeWorkspace).toEqual({ section: "security", securityMode: "logins" });
  expect(operatorNoticeDestination({ operatorShortcut: { kind: "workspace", section: "documents", companyDocumentId: 88 } })?.nativeWorkspace).toEqual({ section: "documents", companyDocumentId: 88 });
});

it("opens a support reply only on its exact native support request",()=>{
 expect(operatorNoticeDestination({operatorShortcut:{kind:"workspace",section:"support",supportRequestId:11,label:"Open support reply"}})?.nativeWorkspace).toEqual({section:"support",supportRequestId:11});
 expect(operatorNoticeDestination({operatorShortcut:{kind:"workspace",section:"support",supportRequestId:0}})).toBeNull();
});
