type Destination = { href: string; label: string };

export function notificationDestination(meta: Record<string, unknown>): Destination | null {
  const kind = String(meta.notificationKind || meta.kind || "").toLowerCase();
  const id = (value: unknown) => {
    const number = typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value)) ? Number(value) : NaN;
    return Number.isSafeInteger(number) && number > 0 ? number : null;
  };
  const applicationId = id(meta.applicationId);
  const relatedPropertyId = id(meta.relatedPropertyId);
  if (/^merchant_application_(return|reject|approve)$/.test(kind) && applicationId && relatedPropertyId) {
    return { href: `/owner/nrms/payments?property=${relatedPropertyId}&application=${applicationId}#application-status`, label: "View payment application" };
  }
  const bookingReference = typeof meta.bookingReference === "string" ? meta.bookingReference : "";
  if (kind === "event_hire_request") {
    const ref = typeof meta.reference === "string" ? meta.reference : "";
    return /^er_[A-Za-z0-9_-]{32}$/.test(ref)
      ? { href: `/owner/properties/events?tab=requests&ref=${ref}`, label: "Review date request" }
      : { href: "/owner/properties/events?tab=requests", label: "View date requests" };
  }
  if (kind === "event_hire_booking") {
    const ref = typeof meta.reference === "string" ? meta.reference : "";
    return /^ebk_[A-Za-z0-9_-]{32}$/.test(ref)
      ? { href: `/owner/properties/events?tab=bookings&eventBooking=${ref}`, label: "View event booking" }
      : { href: "/owner/properties/events?tab=bookings", label: "View event bookings" };
  }
  if (kind === "event_guests_coming") return { href: "/owner/properties/availability", label: "Open my rooms" };
  if (kind.startsWith("long_stay_")) {
    const ref = typeof meta.tenancyRef === "string" ? meta.tenancyRef : "";
    // About the home, not one booking.
    if (["long_stay_addon_decided", "long_stay_inspection_passed", "long_stay_inspection_failed", "long_stay_reinspection_requested"].includes(kind)) {
      return { href: "/owner/long-stays/homes", label: "View homes" };
    }
    return /^tn_[A-Za-z0-9_-]{22}$/.test(ref)
      ? { href: `/owner/long-stays/${ref}`, label: kind === "long_stay_reservation_received" ? "Review reservation" : "View booking" }
      : { href: "/owner/long-stays", label: "Open long stays" };
  }
  if (/^bk_[A-Za-z0-9_-]{22}$/.test(bookingReference) && ["booking_created", "invoice_paid", "cancellation_reviewing", "cancellation_processing", "cancellation_refunded", "cancellation_rejected", "booking_cancelled_by_guest", "booking_moved_here"].includes(kind)) {
    return { href: `/owner/bookings/checked-in/${bookingReference}`, label: "View booking" };
  }
  if (["booking_move_check", "booking_move_asked"].includes(kind) && /^bk_[A-Za-z0-9_-]{22}$/.test(bookingReference)) {
    return { href: `/owner/move/${bookingReference}`, label: "Answer now" };
  }
  const propertyId = id(meta.propertyId);
  if (propertyId && ["property_submitted", "property_approved", "property_rejected", "property_suspended", "property_unsuspended"].includes(kind)) {
    return { href: `/owner/properties/${propertyId}`, label: "View property" };
  }
  if (propertyId && (kind === "event_hire_approved" || kind === "event_hire_returned")) {
    return { href: `/owner/properties/${propertyId}/events`, label: kind === "event_hire_returned" ? "Fix event hire" : "View event hire" };
  }
  if (kind === "property_review_received") {
    return { href: "/owner/reviews", label: "Read and reply" };
  }
  if (kind === "sales_owner_confirmation_requested" || kind === "sales_owner_confirmation_reminder") {
    return { href: "/owner/partner-confirmations", label: "Answer now" };
  }
  // Only known, record-specific URLs are accepted from notification metadata.
  // A section landing page is not a reliable destination for an individual update.
  const actionUrl = typeof meta.actionUrl === "string" ? meta.actionUrl.trim() : "";
  if (/^\/owner\/revenue\/receipts\/[1-9]\d*$/.test(actionUrl)) return { href: actionUrl, label: "View receipt" };
  return null;
}
