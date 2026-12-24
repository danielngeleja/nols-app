/** The kinds of admin record that carry an opaque reference in their page URL. */
export type AdminRecordKind =
  | "booking" | "user" | "owner" | "driver" | "agent" | "tour" | "cancellation" | "tour-case"
  | "disbursement-batch" | "property" | "merchant-application" | "transport-payout" | "owner-invoice" | "group-stay";

/** Default detail page for each kind. */
export const ADMIN_RECORD_BASE: Record<AdminRecordKind, string> = {
  booking: "/admin/bookings",
  user: "/admin/users",
  owner: "/admin/owners",
  driver: "/admin/drivers/file",
  agent: "/admin/agents",
  tour: "/admin/agents/tour-revenue",
  cancellation: "/admin/cancellations",
  "tour-case": "/admin/cancellations/tours",
  "disbursement-batch": "/admin/disbursements/batches",
  property: "/admin/nrms",
  "merchant-application": "/admin/nrms/merchants",
  "transport-payout": "/admin/drivers/invoices/review",
  "owner-invoice": "/admin/revenue",
  "group-stay": "/admin/group-stays/bookings",
};
