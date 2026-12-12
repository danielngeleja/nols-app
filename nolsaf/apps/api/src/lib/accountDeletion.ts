import type { Prisma } from "@prisma/client";

export type DeletionBlocker = { code: string; title: string; count: number; action: string; href: string };
export type DeletionReview = { eligible: boolean; confirmationName: string; blockers: DeletionBlocker[]; checkedAt: string };
type Db = Prisma.TransactionClient;
type RequiredDeletionModel = "tenancy" | "tenancyClaim" | "eventHireTransfer" | "eventHireBooking" | "payoutWithdrawalJob";
function requiredDeletionModel(db: Db, name: RequiredDeletionModel): { count: (input: { where: Record<string, unknown> }) => Promise<number> } {
  const model = (db as unknown as Record<string, { count?: unknown }>)[name];
  if (!model || typeof model.count !== "function") throw new Error(`The API schema cannot verify required account responsibilities: ${name}. Use the current API schema before allowing account closure.`);
  return model as { count: (input: { where: Record<string, unknown> }) => Promise<number> };
}


/** No optional-table fallbacks: if obligations cannot be checked, closure must fail. */
export async function reviewAccountDeletion(db: Db, userId: number, now = new Date()): Promise<DeletionReview> {
  for (const model of ["tenancy", "tenancyClaim", "eventHireTransfer", "eventHireBooking", "payoutWithdrawalJob"] as const) requiredDeletionModel(db, model);
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, role: true, fullName: true, name: true, deletedAt: true, isDisabled: true } });
  if (!user || user.deletedAt || user.isDisabled) throw new Error("Account is unavailable for deletion review.");
  const role = String(user.role).toUpperCase();
  const owner = role === "OWNER", operator = role === "AGENT";
  const blockers: DeletionBlocker[] = [];
  const bookingsHref = owner ? "/owner/bookings" : operator ? "/account/agent/bookings" : "/account/bookings";
  const payoutsHref = owner ? "/owner/payouts" : operator ? "/account/agent/revenues" : "/account/security";
  const checks: Promise<void>[] = [];
  const check = (code: string, title: string, action: string, href: string, work: Promise<number>) => {
    checks.push(work.then(count => {
      if (!Number.isSafeInteger(count) || count < 0) throw new Error("Invalid deletion review count.");
      if (count) blockers.push({ code, title, count, action, href });
    }));
  };
  const terminalBookings = ["CHECKED_OUT", "COMPLETED", "CANCELLED", "CANCELED", "REFUNDED", "EXPIRED", "NO_SHOW", "REJECTED"];
  check("BOOKINGS", "Accommodation bookings", "Complete the stay or resolve the booking through the normal cancellation process.", bookingsHref,
    db.booking.count({ where: { OR: [{ userId }, ...(owner ? [{ property: { ownerId: userId } }] : []), { driverId: userId }], status: { notIn: terminalBookings } } }));
  check("LONG_STAYS", "Long-stay reservations and leases", "Complete or formally close each reservation, lease, move-out or dispute.", owner ? "/owner/long-stays" : "/account/long-stays",
    requiredDeletionModel(db, "tenancy").count({ where: { OR: [{ landlordId: userId }, { tenantId: userId }], status: { notIn: ["CANCELLED", "ENDED"] } } }));
  check("LEASE_CLAIMS", "Unsettled long-stay claims", "Settle or formally resolve the claim before closing your account.", owner ? "/owner/long-stays" : "/account/long-stays",
    requiredDeletionModel(db, "tenancyClaim").count({ where: { OR: [{ landlordId: userId }, { tenantId: userId }], status: { notIn: ["SETTLED", "RECOVERED", "WAIVED"] } } }));
  check("TRIPS", "Transport bookings or assigned trips", "Complete or formally reassign the trip; deleting an account does not cancel it.", role === "DRIVER" ? "/driver/trips" : bookingsHref,
    db.transportBooking.count({ where: { OR: [{ userId }, { driverId: userId }], status: { notIn: ["COMPLETED", "CANCELED", "CANCELLED", "REFUNDED", "EXPIRED", "REJECTED"] } } }));
  check("TOURS", operator ? "Assigned tours" : "Tour bookings", "Complete the tour or arrange a formal transfer or cancellation.", bookingsHref,
    db.tourBooking.count({ where: { OR: [{ customerId: userId }, ...(operator ? [{ operator: { userId } }] : [])], status: { notIn: ["COMPLETED", "CANCELED", "CANCELLED", "REFUNDED", "EXPIRED", "REJECTED"] } } }));
  check("ASSIGNED_CASES", "Assigned tour cases", "Resolve or transfer each assigned case.", bookingsHref,
    db.tourCase.count({ where: { assignedToUserId: userId, OR: [{ status: { notIn: ["RESOLVED", "REJECTED", "CLOSED", "WITHDRAWN", "CANCELLED"] } }, { status: "REJECTED", booking: { OR: [{ status: { in: ["CANCELED", "REFUNDED"] } }, { payoutStatus: "HELD" }] } }] } }));
  check("HOUSEKEEPING", "Assigned room tasks", "Complete the task or ask a manager to reassign it.", owner ? "/owner/nrms/calendar" : "/account/security",
    db.nrmsHousekeepingTask.count({ where: { assignedToId: userId, status: { notIn: ["DONE", "CANCELLED"] } } }));
  check("SERVICE_CASES", "Assigned service cases", "Resolve the service case or transfer responsibility.", owner ? "/owner/nrms/calendar" : "/account/security",
    db.nrmsServiceCase.count({ where: { assignedToId: userId, status: { notIn: ["RESOLVED", "CLOSED", "CANCELLED"] } } }));
  check("GUEST_INQUIRIES", "Assigned guest enquiries", "Resolve the enquiry or ask a manager to reassign it.", owner ? "/owner/nrms/calendar" : "/account/security",
    db.nrmsGuestInquiry.count({ where: { assignedToId: userId, status: { notIn: ["RESOLVED", "CONVERTED", "CLOSED"] } } }));
  check("WORK_ITEMS", "Assigned operations work", "Complete the work or have it formally reassigned.", "/account/security",
    db.adminWorkItem.count({ where: { assignedToId: userId, status: { not: "RESOLVED" } } }));
  check("TRANSFERS", "Unsettled payout transfers", "Wait for settlement or ask support to resolve the transfer.", payoutsHref,
    db.disbursement.count({ where: { payoutAccount: { userId }, status: { notIn: ["PAID", "CANCELLED", "CANCELED"] } } }));
  check("EVENT_TRANSFERS", "Unsettled event transfers", "Complete settlement or resolve the outstanding transfer.", payoutsHref,
    requiredDeletionModel(db, "eventHireTransfer").count({ where: { payeeUserId: userId, status: { notIn: ["PAID", "CANCELLED", "CANCELED", "VOID"] } } }));
  if (owner) {
    check("ROOM_RESERVATIONS", "External and front-desk reservations", "Complete or formally close the reservation in Room availability.", "/owner/nrms/calendar",
      db.reservation.count({ where: { ownerId: userId, bookingId: null, status: { notIn: ["CHECKED_OUT", "CANCELLED", "NO_SHOW", "EXPIRED"] } } }));
    check("EXTERNAL_STAYS", "Upcoming external stays", "Complete or resolve each external stay in Room availability.", "/owner/nrms/calendar",
      db.propertyAvailabilityBlock.count({ where: { property: { ownerId: userId }, endDate: { gt: now }, migratedReservationId: null, OR: [{ guestName: { not: null } }, { kind: { in: ["EXTERNAL_LEGACY", "AMBIGUOUS", "CHANNEL_CALENDAR"] } }, { kind: null, source: { in: ["AIRBNB", "BOOKING_COM", "WALK_IN", "OTHER"] } }] } }));
    check("EVENT_BOOKINGS", "Venue bookings", "Complete or formally close each venue booking.", "/owner/properties/events",
      requiredDeletionModel(db, "eventHireBooking").count({ where: { ownerId: userId, status: { notIn: ["COMPLETED", "CANCELLED", "CANCELED", "EXPIRED"] } } }));
    check("INVOICES", "Unsettled owner invoices", "Complete payout processing or resolve the outstanding invoice.", payoutsHref,
      db.invoice.count({ where: { ownerId: userId, status: { notIn: ["PAID", "DISBURSED", "CANCELLED", "CANCELED", "VOID"] }, OR: [{ netPayable: { gt: 0 } }, { total: { gt: 0 } }] } }));
    check("PAYOUT_BALANCE", "Unsettled payout releases", "Withdraw available funds or resolve held and processing payouts.", payoutsHref,
      db.payoutRelease.count({ where: { ownerId: userId, status: { notIn: ["RELEASED", "CANCELLED", "CANCELED"] } } }));
    check("PAYOUT_RECOVERIES", "Outstanding refunds and recoveries", "Settle the refund or chargeback recovery with NoLSAF.", payoutsHref,
      db.ownerPayoutRecovery.count({ where: { ownerId: userId, status: { notIn: ["RECOVERED", "WAIVED"] } } }));
    check("WITHDRAWALS", "Pending withdrawals", "Wait for the withdrawal to finish or have it formally resolved.", payoutsHref,
      requiredDeletionModel(db, "payoutWithdrawalJob").count({ where: { ownerId: userId, status: { notIn: ["DONE", "CANCELLED"] } } }));
    check("LEASE_PAYOUTS", "Unsettled long-stay payments", "Finish the first-month release, refund or payment review.", "/owner/long-stays",
      requiredDeletionModel(db, "tenancy").count({ where: { landlordId: userId, paidAt: { not: null }, payoutStatus: { notIn: ["RELEASED", "REFUNDED"] } } }));
  }
  if (operator) {
    check("PLAN_REQUESTS", "Assigned planning requests", "Complete the request or arrange reassignment with NoLSAF.", bookingsHref,
      db.planRequest.count({ where: { assignedAgentRelation: { userId }, status: { notIn: ["COMPLETED", "CLOSED", "CANCELLED", "CANCELED", "REJECTED"] } } }));
    check("TOUR_PAYOUTS", "Unsettled tour earnings", "Finish claiming or settling the tour payout.", payoutsHref,
      db.tourBooking.count({ where: { operator: { userId }, paymentStatus: "PAID", operatorPayoutAmount: { gt: 0 }, payoutStatus: { notIn: ["DISBURSED", "REFUNDED", "CANCELLED"] } } }));
  }
  if (role === "DRIVER") {
    check("TRIP_PAYOUTS", "Unsettled trip earnings", "Complete or resolve the trip payout.", "/driver/earnings",
      db.transportPayout.count({ where: { driverId: userId, status: { notIn: ["PAID", "CANCELLED", "CANCELED"] } } }));
    check("REFERRAL_WITHDRAWALS", "Pending referral withdrawals", "Complete or resolve the withdrawal.", "/driver/earnings",
      db.referralWithdrawal.count({ where: { driverId: userId, status: { notIn: ["PAID", "REJECTED", "CANCELLED"] } } }));
  }
  await Promise.all(checks);
  const confirmationName = (user.fullName || user.name || "").trim();
  if (!confirmationName) blockers.push({ code: "ACCOUNT_NAME", title: "Account identity needs attention", count: 1, action: "Save your full name in your profile before requesting closure.", href: owner ? "/owner/profile" : "/account/security" });
  if (role === "ADMIN") blockers.push({ code: "ADMIN_HANDOVER", title: "Administrator handover", count: 1, action: "Contact another administrator to transfer your responsibilities.", href: "/admin" });
  blockers.sort((a, b) => a.code.localeCompare(b.code));
  return { eligible: blockers.length === 0, confirmationName, blockers, checkedAt: now.toISOString() };
}

export async function closeReviewedAccount(db: Db, userId: number, confirmationName: string, now = new Date()) {
  const review = await reviewAccountDeletion(db, userId, now);
  if (!review.eligible) return { closed: false as const, review };
  if (confirmationName.trim().toLocaleLowerCase() !== review.confirmationName.toLocaleLowerCase()) throw new Error("CONFIRMATION_NAME_MISMATCH");
  // Keep booking and financial records. Withdraw listings and operator availability
  // before disabling the identity, so closure cannot leave publicly bookable inventory.
  await db.property.updateMany({ where: { ownerId: userId }, data: { status: "SUSPENDED" } });
  await db.agent.updateMany({ where: { userId }, data: { status: "SUSPENDED", isAvailable: false } });
  await db.tourPackage.updateMany({ where: { operator: { userId } }, data: { status: "ARCHIVED", archivedAt: now } });
  await db.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
  await db.user.update({ where: { id: userId }, data: { deletedAt: now, isDisabled: true, tokensValidAfter: now, name: "Deleted Account", fullName: null, email: `deleted_${userId}_${now.getTime()}@nolsaf.invalid`, phone: null, avatarUrl: null } });
  return { closed: true as const, review };
}
