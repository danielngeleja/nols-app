import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const offer = vi.hoisted(() => vi.fn());
vi.mock("./addon.js", () => ({ publicAddonOffer: offer }));
import { inspectionNow, ownerMonthlyHomes } from "./ownerHomes.js";

const today = "2026-12-22";
const pass = { propertyId: 1, publicRef: "li_p", status: "PASSED", validUntil: new Date("2027-06-01"), reviewedAt: new Date("2026-06-01"), corrections: [] };
const listing = { kind: "ADDON", addonStatus: "APPROVED", monthlyRent: 1_000_000, currency: "TZS", minTermMonths: 3, upfrontMonths: 3, discounts: null, availableFrom: new Date("2026-12-01"),
  addonRooms: [{ roomCode: "A", maxLeases: 2, monthlyRent: null }] };
function db(over: any = {}) {
  const row = { id: 1, nrmsBookingKey: "k", title: "Ecojoma", status: "APPROVED", photos: ["p.jpg"], rentalMode: "NIGHTLY", roomsSpec: [], longStayListing: { ...listing, ...over.listing }, ...over.row };
  return {
    property: { findMany: vi.fn(async () => [row]) },
    longStayInspection: { findMany: vi.fn(async () => over.visits ?? [pass]) },
    tenancy: { findMany: vi.fn(async () => over.tenancies ?? []) },
    systemSetting: { findUnique: vi.fn(async () => null) },
    longStayLandlordGrant: { findUnique: vi.fn(async () => ("grant" in over ? over.grant : { enabledAt: new Date() })) },
  };
}
const home = async (over?: any) => (await ownerMonthlyHomes(db(over), 9, today)).homes[0];
beforeEach(() => { vi.stubEnv("LONG_STAY_OPEN", "1"); offer.mockResolvedValue({ options: [{ room: { code: "A" }, availableFrom: "2026-12-24" }] }); });
afterEach(() => vi.unstubAllEnvs());

describe("owner monthly homes", () => {
  it("only reads the signed-in owner's homes", async () => {
    const d = db();
    await ownerMonthlyHomes(d, 9, today);
    expect((d.property.findMany.mock.calls as any)[0][0].where.ownerId).toBe(9);
  });
  it("is open only when listed, inspected and switched on", async () => {
    expect(await home()).toMatchObject({ stage: "OPEN", units: [{ total: 2, let: 0, freeFrom: "2026-12-24" }] });
    expect((await home({ visits: [] })).stage).toBe("INSPECTION");
    expect((await home({ listing: { addonStatus: "PENDING" } })).stage).toBe("REVIEW");
    expect((await home({ row: { status: "PENDING" } })).stage).toBe("REVIEW");
    expect((await home({ listing: { currency: "USD" } })).stage).toBe("TERMS");
    expect((await home({ grant: null })).stage).toBe("CLOSED");
    vi.stubEnv("LONG_STAY_OPEN", "");
    expect((await home()).stage).toBe("CLOSED");
  });
  it("counts let units per type and is full only when every one is held", async () => {
    const t = { propertyId: 1, roomCode: "a", status: "ACTIVE", endDate: new Date("2027-03-01") };
    expect(await home({ tenancies: [t] })).toMatchObject({ stage: "OPEN", units: [{ let: 1 }] });
    expect(await home({ tenancies: [t, t] })).toMatchObject({ stage: "FULL", units: [{ let: 2 }] });
  });
  it("splits the first month the way a lease would", async () => {
    const f = (await home()).units[0].firstMonth!;
    expect(f.commission + f.payout).toBe(f.rent);
    expect(f).toMatchObject({ rent: 1_000_000, direct: 2_000_000, directMonths: 2, termMonths: 3 });
  });
});
describe("the visit that matters now", () => {
  it("keeps a current pass over a newer open visit, and reports a lapsed one", () => {
    expect(inspectionNow([{ ...pass, publicRef: "li_n", status: "ASSIGNED", reviewedAt: null }, pass], today).state).toBe("PASSED");
    expect(inspectionNow([{ ...pass, validUntil: new Date("2026-12-01") }], today).state).toBe("EXPIRED");
    expect(inspectionNow([{ ...pass, status: "FAILED", corrections: [{ id: 1 }] }], today)).toMatchObject({ state: "FAILED", corrected: true });
  });
});
