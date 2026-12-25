import { describe, expect, it, vi } from "vitest";
import { accrueDistributionReferral, blockedPickIds, eatMonthRange, referralSettings, splitAtCap } from "./salesDistributionReferral.js";

const NOW = new Date("2026-12-10T12:00:00Z");
const PAID = new Date("2026-12-10T08:00:00Z");

function makeTx(over: Record<string, any> = {}) {
  const created: any[] = [];
  const tx: any = {
    created,
    salesCommission: {
      findUnique: vi.fn(async ({ where }: any) => (over.supply && where.sourceKey === "INVOICE:7" ? over.supply : null)),
      create: vi.fn(async ({ data }: any) => { const row = { id: created.length + 1, ...data }; created.push(row); return row; }),
      aggregate: vi.fn(async () => ({ _sum: { commissionAmount: over.usedThisMonth ?? 0 } })),
    },
    invoice: {
      findUnique: vi.fn(async () => ({
        id: 7, status: "PAID", commissionPercent: 10, commissionAmount: 100_000, taxPercent: 0, paidAt: PAID, bookingId: 70,
        booking: {
          propertyId: 5, status: "CONFIRMED", checkOut: new Date("2026-12-20T09:00:00Z"), createdAt: PAID, userId: 900, guestPhone: null,
          user: { email: "guest@example.com", phone: "0700000001" }, cancellationRequests: [],
          property: { title: "Hotel A", currency: "TZS" },
          ...(over.booking || {}),
        },
      })),
    },
    salesPortfolioBooking: { findUnique: vi.fn(async () => (over.noLink ? null : { bookingId: 70, partnerId: 3 })) },
    salesPartnerContract: { findFirst: vi.fn(async () => ({ id: 11, distributionReferralRate: 15 })) },
    salesPartnerProfile: {
      findUnique: vi.fn(async ({ select }: any) => (select?.payoutAccount !== undefined
        ? { userId: 300, phone: "0700000300", payoutAccount: null, user: { email: "partner@example.com", phone: "0700000300" } }
        : { status: "ACTIVE", suspendedAt: null, terminatedAt: null, payoutHoldAt: null, distributionPausedAt: null, userId: 300, ...(over.partner || {}) })),
    },
    propertySalesAttribution: { findUnique: vi.fn(async () => over.attribution ?? null) },
    bookingChannelAttribution: { findUnique: vi.fn(async () => over.channel ?? null) },
    referralEarning: { findFirst: vi.fn(async () => over.driver ?? null) },
    property: { findUnique: vi.fn(async () => ({ owner: { id: 800, email: "owner@example.com", phone: "0700000800" } })) },
    payoutAccount: { findMany: vi.fn(async () => []) },
    auditLog: { create: vi.fn(async () => ({})) },
  };
  return tx;
}

describe("collection referral accrual", () => {
  it("pays 15% of NoLSAF's net on an unsigned property", async () => {
    const tx = makeTx();
    const result = await accrueDistributionReferral(tx, 7, NOW);
    expect(result.created).toBe(true);
    expect(tx.created).toHaveLength(1);
    expect(tx.created[0]).toMatchObject({ type: "DISTRIBUTION_REFERRAL", sourceKey: "DISTRIBUTION_INVOICE:7", status: "VALIDATING", commissionAmount: 15_000, salesPartnerId: 3, contractId: 11 });
  });

  it("waits for the payment to settle", async () => {
    const tx = makeTx();
    const result = await accrueDistributionReferral(tx, 7, new Date(PAID.getTime() + 60_000));
    expect(result.skippedReason).toBe("SETTLING");
    expect(tx.created).toHaveLength(0);
  });

  it("does nothing without a collection booking", async () => {
    const tx = makeTx({ noLink: true });
    expect((await accrueDistributionReferral(tx, 7, NOW)).skippedReason).toBe("NO_COLLECTION_BOOKING");
  });

  it("never pays a referral when another partner signed the property", async () => {
    const tx = makeTx({ attribution: { salesPartnerId: 9, status: "ACTIVE" } });
    await accrueDistributionReferral(tx, 7, NOW);
    expect(tx.created[0]).toMatchObject({ status: "REVERSED", reversalReason: expect.stringContaining("A partner signed") });
  });

  it("pays the event's share, not the full referral, on a stay another partner signed", async () => {
    const tx = makeTx({ attribution: { salesPartnerId: 9, status: "ACTIVE" } });
    tx.salesEventBooking = { findUnique: vi.fn(async () => ({ partnerId: 3, sharerRatePercent: 4 })) };
    await accrueDistributionReferral(tx, 7, NOW);
    expect(tx.created[0]).toMatchObject({ status: "VALIDATING", commissionRate: 4, commissionAmount: 4_000, description: "Event stay shared, paid invoice #7" });
  });

  it("keeps the normal referral on an unsigned stay booked from an event page", async () => {
    const tx = makeTx();
    tx.salesEventBooking = { findUnique: vi.fn(async () => ({ partnerId: 3, sharerRatePercent: 4 })) };
    await accrueDistributionReferral(tx, 7, NOW);
    expect(tx.created[0].commissionAmount).toBe(15_000);
  });

  it("gives no referral on top for the partner's own signed property", async () => {
    const tx = makeTx({ attribution: { salesPartnerId: 3, status: "ACTIVE" } });
    await accrueDistributionReferral(tx, 7, NOW);
    expect(tx.created[0]).toMatchObject({ status: "REVERSED", reversalReason: expect.stringContaining("You signed this property") });
  });

  it("refuses when a supply commission already stands on the invoice", async () => {
    const tx = makeTx({ supply: { status: "VALIDATING", salesPartnerId: 9 } });
    await accrueDistributionReferral(tx, 7, NOW);
    expect(tx.created[0].status).toBe("REVERSED");
  });

  it("an ended attribution no longer blocks", async () => {
    const tx = makeTx({ attribution: { salesPartnerId: 9, status: "REVOKED", commissionStartsAt: new Date("2025-01-01"), commissionEndsAt: new Date("2026-01-01") } });
    await accrueDistributionReferral(tx, 7, NOW);
    expect(tx.created[0].status).toBe("VALIDATING");
  });

  it("Agency Desk and driver referrals win", async () => {
    const agency = makeTx({ channel: { status: "ACTIVE" } });
    await accrueDistributionReferral(agency, 7, NOW);
    expect(agency.created[0].reversalReason).toContain("Agency Desk");
    const driver = makeTx({ driver: { id: 1 } });
    await accrueDistributionReferral(driver, 7, NOW);
    expect(driver.created[0].reversalReason).toContain("driver referral");
  });

  it("refuses the partner's own stay and a paused or held partner", async () => {
    const own = makeTx({ booking: { userId: 300 } });
    await accrueDistributionReferral(own, 7, NOW);
    expect(own.created[0].reversalReason).toContain("guest on this booking is the sales partner");
    const paused = makeTx({ partner: { distributionPausedAt: new Date() } });
    await accrueDistributionReferral(paused, 7, NOW);
    expect(paused.created[0].reversalReason).toContain("paused");
    const hold = makeTx({ partner: { payoutHoldAt: new Date() } });
    await accrueDistributionReferral(hold, 7, NOW);
    expect(hold.created[0].reversalReason).toContain("on hold");
  });

  it("splits at the monthly cap and holds the rest for review", async () => {
    const tx = makeTx({ usedThisMonth: 290_000 });
    await accrueDistributionReferral(tx, 7, NOW);
    expect(tx.created).toHaveLength(2);
    expect(tx.created[0]).toMatchObject({ sourceKey: "DISTRIBUTION_INVOICE:7", commissionAmount: 10_000 });
    expect(tx.created[0].heldForReviewAt).toBeUndefined();
    expect(tx.created[1]).toMatchObject({ sourceKey: "DISTRIBUTION_INVOICE:7:HELD", commissionAmount: 5_000, heldForReviewAt: NOW });
  });

  it("holds the whole earning once the cap is used up", async () => {
    const tx = makeTx({ usedThisMonth: 300_000 });
    await accrueDistributionReferral(tx, 7, NOW);
    expect(tx.created).toHaveLength(1);
    expect(tx.created[0]).toMatchObject({ sourceKey: "DISTRIBUTION_INVOICE:7", commissionAmount: 15_000, heldForReviewAt: NOW });
  });
});

describe("cap helpers", () => {
  it("splits an amount at the cap", () => {
    expect(splitAtCap(15_000, 0, 300_000)).toEqual({ released: 15_000, held: 0 });
    expect(splitAtCap(15_000, 295_000, 300_000)).toEqual({ released: 5_000, held: 10_000 });
    expect(splitAtCap(15_000, 400_000, 300_000)).toEqual({ released: 0, held: 15_000 });
  });

  it("uses the EAT calendar month", () => {
    // 31 Dec 22:00 UTC is already 1 January in Dar es Salaam.
    const { start, end } = eatMonthRange(new Date("2026-12-31T22:00:00Z"));
    expect(start.toISOString()).toBe("2026-12-31T21:00:00.000Z");
    expect(end.toISOString()).toBe("2027-01-31T21:00:00.000Z");
  });
});

describe("referral admin settings", () => {
  it("is off before an admin switches it on, with the 300k default cap", async () => {
    const s = await referralSettings({ systemSetting: { findUnique: vi.fn(async () => null) } });
    expect(s).toMatchObject({ enabled: false, switchedOn: false, monthlyCap: 300_000 });
  });

  it("uses the admin switch and cap", async () => {
    const s = await referralSettings({ systemSetting: { findUnique: vi.fn(async () => ({ salesReferralsEnabled: true, salesReferralMonthlyCap: "150000.00" })) } });
    expect(s).toMatchObject({ enabled: true, switchedOn: true, forcedOff: false, monthlyCap: 150_000 });
  });

  it("the server env forces it off whatever the admin chose", async () => {
    vi.stubEnv("SALES_DISTRIBUTION_REFERRALS_ENABLED", "false");
    try {
      const s = await referralSettings({ systemSetting: { findUnique: vi.fn(async () => ({ salesReferralsEnabled: true, salesReferralMonthlyCap: 300000 })) } });
      expect(s).toMatchObject({ enabled: false, switchedOn: true, forcedOff: true });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("reads as off and unblocked when the tables are missing", async () => {
    expect((await referralSettings({})).enabled).toBe(false);
    expect((await blockedPickIds({}, [1, 2])).size).toBe(0);
    expect([...(await blockedPickIds({ salesPickBlock: { findMany: vi.fn(async () => [{ propertyId: 2 }]) } }, [1, 2]))]).toEqual([2]);
  });
});