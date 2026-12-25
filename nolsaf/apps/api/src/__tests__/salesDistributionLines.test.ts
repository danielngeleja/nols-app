// Lines of business, tours in collections and long-stay picks
// (docs/SALES_DISTRIBUTION.md): who may sell what, and who is paid.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { checkSalesLines, formatSalesLines, lineForRentalMode, parseSalesLines, partnerLines, rentalModesFor } from "../lib/salesLines.js";
import { accrueDistributionTour, recordPortfolioTourBooking, tourCard, tourCards } from "../lib/salesDistributionTours.js";
import { accrueDistributionLongStay } from "../lib/salesDistributionLongStay.js";
import { HELD_REFERRAL_KEY } from "../lib/salesDistributionReferral.js";

const DAY = 86_400_000;
const NOW = new Date("2026-12-19T10:00:00Z");
const TOKEN = "a".repeat(32);
const contract = { id: 5, status: "ACTIVE", startsAt: new Date(NOW.getTime() - 100 * DAY), expiresAt: new Date(NOW.getTime() + 200 * DAY), distributionReferralRate: "15.00" };

function makeDb() {
  const fn = () => vi.fn();
  const db: any = {
    salesPortfolioVisit: { findUnique: fn() },
    salesPortfolioTour: { findFirst: fn() },
    salesPortfolioTourOpen: { findFirst: fn() },
    salesPortfolioTourBooking: { findUnique: fn(), create: fn() },
    salesPortfolioTenancy: { findUnique: fn() },
    tourBooking: { findUnique: fn() },
    tourBookingAttribution: { findUnique: fn() },
    tenancy: { findUnique: fn() },
    salesPartnerProfile: { findUnique: fn() },
    salesPartnerContract: { findFirst: fn() },
    propertySalesAttribution: { findUnique: fn() },
    property: { findUnique: fn() },
    payoutAccount: { findMany: fn() },
    user: { findUnique: fn() },
    agent: { findUnique: fn() },
    systemSetting: { findUnique: fn() },
    salesCommission: { findUnique: fn(), create: fn(), aggregate: fn() },
    auditLog: { create: fn() },
  };
  db.$transaction = vi.fn(async (op: any) => op(db));
  return db;
}

const partner = (o: any = {}) => ({
  status: "ACTIVE", suspendedAt: null, terminatedAt: null, payoutHoldAt: null, distributionPausedAt: null,
  userId: 501, phone: "0712000111", payoutAccount: null, user: { email: "partner@example.com", phone: "0712000111" }, ...o,
});
const completedTour = (o: any = {}) => ({
  id: 700, bookingCode: "TOUR-1", title: "Serengeti 3 days", status: "COMPLETED", paymentStatus: "PAID",
  paidAt: new Date(NOW.getTime() - 20 * DAY), completedAt: new Date(NOW.getTime() - DAY), currency: "USD",
  commissionAmount: "100", fxTzsPerUnit: "2500", operatorAgentId: 30, packageId: "pkg-1",
  customerId: 900, guestPhone: "0755999888", guestEmail: "guest@example.com", payerPhone: null, ...o,
});

describe("lines of business", () => {
  it("parses, orders and validates lines", () => {
    expect(parseSalesLines("TOURS, stays")).toEqual(["STAYS", "TOURS"]);
    expect(parseSalesLines(null)).toEqual(["STAYS", "LONG_STAY"]);
    expect(formatSalesLines(["TOURS", "STAYS"])).toBe("STAYS,TOURS");
    expect(checkSalesLines([])).toMatchObject({ ok: false });
    expect(checkSalesLines(["FLIGHTS"])).toMatchObject({ ok: false });
    expect(checkSalesLines(["long_stay"])).toEqual({ ok: true, lines: ["LONG_STAY"] });
  });

  it("maps lines to what a collection may show", () => {
    expect(rentalModesFor(["LONG_STAY"])).toEqual(["LONG_STAY"]);
    expect(rentalModesFor(["TOURS"])).toEqual([]);
    expect(lineForRentalMode("LONG_STAY")).toBe("LONG_STAY");
    expect(lineForRentalMode("NIGHTLY")).toBe("STAYS");
  });

  it("falls back to the lines every partner had before the column existed", async () => {
    const db = makeDb();
    db.salesPartnerProfile.findUnique.mockRejectedValue(new Error("Unknown field salesLines"));
    expect(await partnerLines(db, 77)).toEqual(["STAYS", "LONG_STAY"]);
  });

  it("lets admins release held tour and long-stay referrals too", () => {
    expect(HELD_REFERRAL_KEY.test("DISTRIBUTION_TOUR:700:HELD")).toBe(true);
    expect(HELD_REFERRAL_KEY.test("DISTRIBUTION_TENANCY:12")).toBe(true);
    expect(HELD_REFERRAL_KEY.test("AGENCY_TOUR:700")).toBe(false);
  });
});

describe("tour cards", () => {
  it("show the price the guest pays and open the operator's page with the tour selected", () => {
    const card = tourCard({ publicKey: "cm1operatorkey000000000" }, { companyName: "Kili Trails", gallery: ["g.jpg"] }, "pkg-1", { name: "Kili 6 days", pricePerPerson: 1000, currency: "usd", minPax: 2 }, 10);
    expect(card).toMatchObject({ title: "Kili 6 days", operator: "Kili Trails", pricePerPerson: 1100, currency: "USD", minPax: 2, photo: "g.jpg" });
    expect(card.href).toBe("/public/tour-packages/operators/cm1operatorkey000000000/kili-trails?tour=pkg-1");
  });

  it("give each tour of an operator its own trip photo, never a logo, office or proof shot", () => {
    const agent = { publicKey: "cm1operatorkey000000000" };
    const profile = { companyName: "Kili Trails", gallery: ["logo.jpg"], classifiedPhotos: { attractions: ["a.jpg", "b.jpg"], office: ["o.jpg"], proof: ["p.jpg"] } };
    const tour = (id: string, pkg: any = {}) => ({ agent, profile, packageId: id, pkg });
    expect(tourCards([tour("1"), tour("2", { images: ["own.jpg"] }), tour("3"), tour("4")], 10).map((c) => c.photo)).toEqual(["a.jpg", "own.jpg", "b.jpg", "a.jpg"]);
    expect(tourCard(agent, { gallery: ["o.jpg", "p.jpg"], classifiedPhotos: { office: ["o.jpg"], proof: ["p.jpg"] } }, "1", {}, 10).photo).toBeNull();
    const trips = { gallery: ["o.jpg", "a.jpg", "b.jpg", "c.jpg", "d.jpg", "e.jpg"], classifiedPhotos: { office: ["o.jpg"] } };
    const photos = (pkg: any, turn = 0) => tourCard(agent, trips, "1", pkg, 10, turn).photos;
    expect(photos({ images: ["x.jpg", "y.jpg", "x.jpg"] })).toEqual(["x.jpg", "y.jpg"]);
    expect(photos({ images: ["x.jpg"] })).toEqual(["x.jpg", "a.jpg", "b.jpg", "c.jpg"]);
    expect(photos({}, 1)).toEqual(["b.jpg", "c.jpg", "d.jpg", "e.jpg"]);
  });
});

describe("recordPortfolioTourBooking", () => {
  let db: any;
  beforeEach(() => {
    db = makeDb();
    db.salesPortfolioVisit.findUnique.mockResolvedValue({ id: 3, partnerId: 77, firstOpenedAt: new Date(Date.now() - DAY) });
    db.tourBooking.findUnique.mockResolvedValue(completedTour());
    db.tourBookingAttribution.findUnique.mockResolvedValue(null);
    db.salesPortfolioTour.findFirst.mockResolvedValue({ id: 1 });
    db.salesPortfolioTourOpen.findFirst.mockResolvedValue({ id: 1 });
    db.salesPartnerProfile.findUnique.mockResolvedValue(partner());
  });

  it("records a tour opened from the collection and booked", async () => {
    expect(await recordPortfolioTourBooking(db, TOKEN, 700)).toBe(true);
    expect(db.salesPortfolioTourBooking.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tourBookingId: 700, partnerId: 77, operatorAgentId: 30, packageId: "pkg-1" }) });
  });

  it("leaves the tour to an Agency Desk link that already credited it: one partner per tour", async () => {
    db.tourBookingAttribution.findUnique.mockResolvedValue({ id: 9 });
    expect(await recordPortfolioTourBooking(db, TOKEN, 700)).toBe(false);
    expect(db.salesPortfolioTourBooking.create).not.toHaveBeenCalled();
  });

  it("needs the visit to have opened that tour, and the partner not to be the traveller", async () => {
    db.salesPortfolioTourOpen.findFirst.mockResolvedValue(null);
    expect(await recordPortfolioTourBooking(db, TOKEN, 700)).toBe(false);
    db.salesPortfolioTourOpen.findFirst.mockResolvedValue({ id: 1 });
    db.tourBooking.findUnique.mockResolvedValue(completedTour({ customerId: 501 }));
    expect(await recordPortfolioTourBooking(db, TOKEN, 700)).toBe(false);
    expect(db.salesPortfolioTourBooking.create).not.toHaveBeenCalled();
  });
});

describe("accrueDistributionTour", () => {
  let db: any;
  beforeEach(() => {
    db = makeDb();
    db.salesCommission.findUnique.mockResolvedValue(null);
    db.salesPortfolioTourBooking.findUnique.mockResolvedValue({ tourBookingId: 700, partnerId: 77 });
    db.tourBooking.findUnique.mockResolvedValue(completedTour());
    db.salesPartnerContract.findFirst.mockResolvedValue(contract);
    db.systemSetting.findUnique.mockResolvedValue({ taxPercent: 18, salesReferralMonthlyCap: 300000 });
    db.salesPartnerProfile.findUnique.mockResolvedValue(partner());
    db.tourBookingAttribution.findUnique.mockResolvedValue(null);
    db.agent.findUnique.mockResolvedValue({ userId: 300, user: { email: "operator@example.com", phone: "0766000000" } });
    db.payoutAccount.findMany.mockResolvedValue([]);
    db.salesCommission.aggregate.mockResolvedValue({ _sum: { commissionAmount: 0 } });
    db.salesCommission.create.mockImplementation(async ({ data }: any) => ({ id: 1, ...data }));
  });

  it("pays the referral rate on NoLSAF's net tour commission once the tour is completed", async () => {
    const result = await accrueDistributionTour(db, 700, NOW);
    expect(result.created).toBe(true);
    const data = db.salesCommission.create.mock.calls[0][0].data;
    // 100 USD commission at 2,500 = 250,000 TZS; less 18% VAT = 205,000; 15% = 30,750.
    expect(data).toMatchObject({ type: "DISTRIBUTION_TOUR", sourceKey: "DISTRIBUTION_TOUR:700", status: "VALIDATING", currency: "TZS", commissionAmount: 30750 });
    expect(data.eligibleAt.getTime()).toBe(completedTour().completedAt.getTime() + 3 * DAY);
  });

  it("waits for completion", async () => {
    db.tourBooking.findUnique.mockResolvedValue(completedTour({ status: "CONFIRMED", completedAt: null }));
    expect(await accrueDistributionTour(db, 700, NOW)).toMatchObject({ created: false, skippedReason: "NOT_COMPLETED" });
    expect(db.salesCommission.create).not.toHaveBeenCalled();
  });

  it("records a refusal when an Agency Desk link credited the same tour", async () => {
    db.tourBookingAttribution.findUnique.mockResolvedValue({ id: 9 });
    await accrueDistributionTour(db, 700, NOW);
    expect(db.salesCommission.create.mock.calls[0][0].data).toMatchObject({ status: "REVERSED", reversalReason: "This tour came through an Agency Desk link." });
  });

  it("holds the part above the shared monthly referral cap", async () => {
    db.salesCommission.aggregate.mockResolvedValue({ _sum: { commissionAmount: 290000 } });
    await accrueDistributionTour(db, 700, NOW);
    const [released, held] = db.salesCommission.create.mock.calls.map((c: any) => c[0].data);
    expect(db.salesCommission.aggregate.mock.calls[0][0].where.type).toEqual({ in: ["DISTRIBUTION_REFERRAL", "DISTRIBUTION_TOUR", "DISTRIBUTION_LONG_STAY"] });
    expect(released).toMatchObject({ sourceKey: "DISTRIBUTION_TOUR:700", commissionAmount: 10000 });
    expect(released.heldForReviewAt).toBeUndefined();
    expect(held).toMatchObject({ sourceKey: "DISTRIBUTION_TOUR:700:HELD", commissionAmount: 20750 });
    expect(held.heldForReviewAt).toBeInstanceOf(Date);
  });
});

describe("accrueDistributionLongStay", () => {
  let db: any;
  const movedIn = new Date(NOW.getTime() - 2 * DAY);
  beforeEach(() => {
    db = makeDb();
    db.salesCommission.findUnique.mockResolvedValue(null);
    db.salesPortfolioTenancy.findUnique.mockResolvedValue({ tenancyId: 12, partnerId: 77 });
    db.tenancy.findUnique.mockResolvedValue({
      id: 12, publicRef: "tn_1", propertyId: 40, tenantId: 900, currency: "TZS", bookingAmount: 625000, tenantFee: 125000, landlordCommission: 250000,
      monthlyRent: 500000, moveInConfirmedAt: movedIn, paidAt: new Date(NOW.getTime() - 30 * DAY), cancelledAt: null, payoutStatus: "PAID", termsSnapshot: {},
    });
    db.salesPartnerContract.findFirst.mockResolvedValue(contract);
    db.systemSetting.findUnique.mockResolvedValue({ taxPercent: 18, salesReferralMonthlyCap: 300000 });
    db.salesPartnerProfile.findUnique.mockResolvedValue(partner());
    db.propertySalesAttribution.findUnique.mockResolvedValue(null);
    db.property.findUnique.mockResolvedValue({ owner: { id: 600, email: "landlord@example.com", phone: "0788000000" } });
    db.payoutAccount.findMany.mockResolvedValue([]);
    db.user.findUnique.mockResolvedValue({ email: "tenant@example.com", phone: "0799000000" });
    db.salesCommission.aggregate.mockResolvedValue({ _sum: { commissionAmount: 0 } });
    db.salesCommission.create.mockImplementation(async ({ data }: any) => ({ id: 1, ...data }));
  });

  it("pays the referral rate on NoLSAF's long-stay fees at move-in, withdrawable after 14 days", async () => {
    await accrueDistributionLongStay(db, 12, NOW);
    const data = db.salesCommission.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ type: "DISTRIBUTION_LONG_STAY", sourceKey: "DISTRIBUTION_TENANCY:12", status: "VALIDATING", propertyId: 40 });
    // Fees 375,000 tax-inclusive at 18%: net 317,796.61; 15% = 47,669.49.
    expect(Number(data.commissionAmount)).toBeCloseTo(47669.49, 1);
    expect(data.eligibleAt.getTime()).toBe(movedIn.getTime() + 14 * DAY);
  });

  it("pays nothing on a home a partner signed: that partner earns the long-stay share", async () => {
    db.propertySalesAttribution.findUnique.mockResolvedValue({ status: "ACTIVE", salesPartnerId: 88 });
    await accrueDistributionLongStay(db, 12, NOW);
    expect(db.salesCommission.create.mock.calls[0][0].data).toMatchObject({ status: "REVERSED", reversalReason: "A partner signed this home, so it earns their long-stay share, not a referral." });
  });

  it("waits for move-in", async () => {
    db.tenancy.findUnique.mockResolvedValue({ id: 12, publicRef: "tn_1", propertyId: 40, tenantId: 900, paidAt: new Date(), moveInConfirmedAt: null, termsSnapshot: {} });
    expect(await accrueDistributionLongStay(db, 12, NOW)).toMatchObject({ created: false, skippedReason: "NOT_MOVED_IN" });
  });
});
