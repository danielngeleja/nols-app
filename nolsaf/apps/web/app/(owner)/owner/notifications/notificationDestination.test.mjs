import assert from "node:assert/strict";
import test from "node:test";
import { notificationDestination } from "./notificationDestination.ts";

test("merchant decision opens its verified property and application", () => {
  assert.deepEqual(notificationDestination({ kind: "merchant_application_return", applicationId: 71, relatedPropertyId: 12, actionUrl: "/owner/nrms/payments" }), {
    href: "/owner/nrms/payments?property=12&application=71#application-status",
    label: "View payment application",
  });
});

test("generic or unverified destinations never become shortcuts", () => {
  assert.equal(notificationDestination({ kind: "merchant_application_return", applicationId: 71, actionUrl: "/owner/nrms/payments" }), null);
  assert.equal(notificationDestination({ kind: "nrms_payment_required" }), null);
  assert.equal(notificationDestination({ kind: "invoice_paid", actionUrl: "/owner/bookings/recent" }), null);
  assert.equal(notificationDestination({ kind: "property_approved", propertyId: "../../admin" }), null);
  assert.equal(notificationDestination({ actionUrl: "https://example.com" }), null);
});

test("an invitation to host opens the page where the owner answers", () => {
  assert.deepEqual(notificationDestination({ kind: "event_programme_invited" }), { href: "/owner/programmes", label: "Answer now" });
});

test("known record destinations use their identifiers", () => {
  const reference = "bk_0123456789abcdefghijkl";
  assert.equal(notificationDestination({ kind: "invoice_paid", bookingId: 25, bookingReference: reference })?.href, `/owner/bookings/checked-in/${reference}`);
  assert.equal(notificationDestination({ kind: "invoice_paid", bookingId: 25 }), null);
  assert.equal(notificationDestination({ kind: "invoice_paid", bookingReference: "75" }), null);
  assert.equal(notificationDestination({ notificationKind: "property_rejected", propertyId: 9 })?.href, "/owner/properties/9");
  assert.equal(notificationDestination({ actionUrl: "/owner/revenue/receipts/42" })?.href, "/owner/revenue/receipts/42");
});

test("long-stay alerts open the reservation and fall back to the list for legacy alerts", () => {
  const ref = "tn_0123456789abcdefghijkl";
  assert.deepEqual(notificationDestination({ notificationKind: "long_stay_reservation_received", tenancyRef: ref }), {
    href: `/owner/long-stays/${ref}`, label: "Review reservation",
  });
  assert.equal(notificationDestination({ notificationKind: "long_stay_payout_paid", tenancyRef: ref })?.href, `/owner/long-stays/${ref}`);
  assert.equal(notificationDestination({ notificationKind: "long_stay_inspection_failed" })?.href, "/owner/long-stays/homes");
  assert.equal(notificationDestination({ notificationKind: "long_stay_reservation_received" })?.href, "/owner/long-stays");
  assert.equal(notificationDestination({ notificationKind: "long_stay_reservation_received", tenancyRef: "../settings" })?.href, "/owner/long-stays");
});

test("venue alerts open the requested date using the saved reference", () => {
  const ref = `er_${"x".repeat(32)}`;
  assert.deepEqual(notificationDestination({ notificationKind: "event_hire_request", reference: ref, href: "/owner/event-requests" }), {
    href: `/owner/properties/events?tab=requests&ref=${ref}`, label: "Review date request",
  });
  assert.equal(notificationDestination({ notificationKind: "event_hire_request", reference: "../settings" })?.href, "/owner/properties/events?tab=requests");
});

test("Hired Events bookings and Long Stay updates open the relevant workspace", () => {
  const ref = `ebk_${"x".repeat(32)}`;
  assert.equal(notificationDestination({ notificationKind: "event_hire_booking", reference: ref })?.href, `/owner/properties/events?tab=bookings&eventBooking=${ref}`);
  assert.equal(notificationDestination({ notificationKind: "event_hire_booking", reference: "../settings" })?.href, "/owner/properties/events?tab=bookings");
  assert.equal(notificationDestination({ notificationKind: "long_stay_lease_signed_owner" })?.href, "/owner/long-stays");
});

test("payout messages open the payout they talk about", () => {
  const to = (kind, source) => notificationDestination({ notificationKind: kind, source })?.href;
  assert.equal(to("owner_payout_withdrawal_paid"), "/owner/payouts/history");
  assert.equal(to("owner_payout_delayed", "OWNER_WITHDRAWAL"), "/owner/payouts/in-progress");
  assert.equal(to("owner_payout_not_sent", "OWNER_INVOICE"), "/owner/payouts/account");
  assert.equal(to("owner_payout_withdrawal_failed"), "/owner/payouts");
  assert.equal(to("owner_payout_event_paid"), "/owner/properties/events?tab=payments");
  assert.equal(to("owner_payout_delayed", "EVENT_HIRE"), "/owner/properties/events?tab=payments");
  assert.equal(to("owner_payout_delayed", "TENANCY"), "/owner/long-stays");
});
