import { beforeEach, describe, expect, it, vi } from "vitest";
import { closeReviewedAccount, reviewAccountDeletion } from "./accountDeletion";
const models = ["booking", "tenancy", "tenancyClaim", "transportBooking", "tourBooking", "tourCase", "nrmsHousekeepingTask", "nrmsServiceCase", "adminWorkItem", "disbursement", "eventHireTransfer", "reservation", "propertyAvailabilityBlock", "eventHireBooking", "invoice", "ownerPayoutRecovery", "payoutRelease", "payoutWithdrawalJob", "planRequest", "referralWithdrawal", "transportPayout", "nrmsGuestInquiry"];
let db: any;
beforeEach(() => {
  db = Object.fromEntries(models.map(model => [model, { count: vi.fn().mockResolvedValue(0) }]));
  db.user = { findUnique: vi.fn().mockResolvedValue({ id: 7, role: "OWNER", fullName: "Saved Owner", name: "Owner" }), update: vi.fn().mockResolvedValue({ id: 7 }) };
  db.notification = { create: vi.fn().mockImplementation(async ({ data }: any) => ({ id: 91, createdAt: new Date(), ...data })) };
  for (const model of ["property", "agent", "tourPackage", "session"]) db[model] = { updateMany: vi.fn().mockResolvedValue({ count: 1 }) };
});
describe("account closure obligations", () => {
  it.each([
    ["booking", "BOOKINGS"], ["reservation", "ROOM_RESERVATIONS"], ["propertyAvailabilityBlock", "EXTERNAL_STAYS"],
    ["tenancy", "LONG_STAYS"], ["tenancyClaim", "LEASE_CLAIMS"], ["invoice", "INVOICES"], ["ownerPayoutRecovery", "PAYOUT_RECOVERIES"], ["nrmsGuestInquiry", "GUEST_INQUIRIES"],
    ["payoutRelease", "PAYOUT_BALANCE"], ["payoutWithdrawalJob", "WITHDRAWALS"], ["disbursement", "TRANSFERS"],
    ["tourCase", "ASSIGNED_CASES"], ["nrmsHousekeepingTask", "HOUSEKEEPING"], ["nrmsServiceCase", "SERVICE_CASES"],
    ["adminWorkItem", "WORK_ITEMS"], ["eventHireBooking", "EVENT_BOOKINGS"], ["eventHireTransfer", "EVENT_TRANSFERS"],
  ])("blocks closure when %s obligations exist", async (model, code) => {
    db[model].count.mockResolvedValue(2);
    const result = await closeReviewedAccount(db, 7, "Saved Owner");
    expect(result.closed).toBe(false); expect(result.review.blockers).toContainEqual(expect.objectContaining({ code, count: 2, action: expect.any(String) }));
    expect(db.user.update).not.toHaveBeenCalled(); expect(db.session.updateMany).not.toHaveBeenCalled();
    expect(db.notification.create).not.toHaveBeenCalled();
  });
  it("checks operator assignments and unsettled tour earnings using the user's actual agent relation", async () => {
    db.user.findUnique.mockResolvedValue({ id: 7, role: "AGENT", name: "Operator" }); db.planRequest.count.mockResolvedValue(3);
    db.tourBooking.count.mockImplementation(async ({ where }: any) => where.payoutStatus ? 2 : 1);
    const review = await reviewAccountDeletion(db, 7);
    expect(review.blockers.map(b => b.code)).toEqual(expect.arrayContaining(["PLAN_REQUESTS", "TOURS", "TOUR_PAYOUTS"]));
    expect(db.planRequest.count).toHaveBeenCalledWith({ where: expect.objectContaining({ assignedAgentRelation: { userId: 7 } }) });
    expect(db.tourBooking.count).toHaveBeenCalledWith({ where: expect.objectContaining({ operator: { userId: 7 }, paymentStatus: "PAID" }) });
  });
  it("blocks closed leases with unsettled money without treating them as active leases", async () => {
    db.tenancy.count.mockImplementation(async ({ where }: any) => where.paidAt ? 1 : 0);
    const review = await reviewAccountDeletion(db, 7);
    expect(review.blockers.map(b => b.code)).toEqual(["LEASE_PAYOUTS"]);
  });
  it("scopes accommodation, payout and lease checks to the signed-in identity", async () => {
    await reviewAccountDeletion(db, 7);
    expect(db.booking.count).toHaveBeenCalledWith({ where: { OR: [{ userId: 7 }, { property: { ownerId: 7 } }, { driverId: 7 }], status: expect.anything() } });
    expect(db.disbursement.count).toHaveBeenCalledWith({ where: expect.objectContaining({ payoutAccount: { userId: 7 } }) });
    expect(db.tenancy.count.mock.calls[0][0].where.OR).toEqual([{ landlordId: 7 }, { tenantId: 7 }]);
    expect(db.reservation.count.mock.calls[0][0].where.bookingId).toBeNull();
  });
  it("fails closed if any obligation source is unavailable or returns invalid data", async () => {
    db.invoice.count.mockRejectedValue(new Error("Database unavailable")); await expect(closeReviewedAccount(db, 7, "Saved Owner")).rejects.toThrow();
    expect(db.user.update).not.toHaveBeenCalled();
    db.invoice.count.mockResolvedValue(undefined); await expect(reviewAccountDeletion(db, 7)).rejects.toThrow("Invalid deletion review count");
  });
  it("requires the saved name on the server and never substitutes an unsaved form value", async () => {
    await expect(closeReviewedAccount(db, 7, "Someone Else")).rejects.toThrow("CONFIRMATION_NAME_MISMATCH"); expect(db.user.update).not.toHaveBeenCalled();
  });
  it("disables the eligible identity and listings while retaining financial and booking records", async () => {
    const result = await closeReviewedAccount(db, 7, " saved owner ", new Date("2026-12-12T00:00:00Z"));
    expect(result.closed).toBe(true);
    expect(db.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 7 }, data: expect.objectContaining({ isDisabled: true, deletedAt: expect.any(Date), fullName: null, phone: null }) }));
    expect(db.property.updateMany).toHaveBeenCalledWith({ where: { ownerId: 7 }, data: { status: "SUSPENDED" } });
    expect(db.agent.updateMany).toHaveBeenCalledWith({ where: { userId: 7 }, data: { status: "SUSPENDED", isAvailable: false } });
    expect(db.session.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 7, revokedAt: null } }));
    expect(db.notification.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      title: "Account closed by its holder",
      body: expect.stringContaining("Owner account #7"),
      meta: expect.objectContaining({ notificationKind: "account_self_closed", accountRole: "OWNER", closedAt: "2026-12-12T00:00:00.000Z" }),
    }) });
  });
});
