import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reserveSchema } from "./tenancyService.js";
import { quoteForHome, acceptLease, acceptOffer, cancelClashingReservations, checkOfferTerms, createReservation, lapseUnansweredReservations, leaseTextOf, reservationLapsed } from "./offerService.js";
import { addMonths, buildLease, leaseHash, leaseRulesFrom, LEASE_VERSION } from "./lease.js";
import { houseRulesOf } from "./offerService.js";
import { rowToTerms, termsToRow } from "./listing.js";
import { sampleLeaseText } from "./leasePreview.js";

const TODAY = "2026-11-21";
const listing = termsToRow({
  monthlyRent: 4500, currency: "TZS", minTermMonths: 6, upfrontMonths: 6, furnished: "FURNISHED",
  utilities: { water: "INCLUDED", electricity: "TENANT", internet: "TENANT", security: "INCLUDED", serviceCharge: "INCLUDED" },
  securityDepositMonths: 1, noticePeriodDays: 30, balanceMethods: ["BANK"], residencyRules: { petsAllowed: false, maxOccupants: 4 }, availableFrom: "2026-12-01",
} as any);

function fakeDb(extra: Record<string, any> = {}) {
  const db: any = {
    property: {
      findUnique: vi.fn(async () => ({ id: 9, ownerId: 3, status: "APPROVED", rentalMode: "LONG_STAY", title: "Sea View Flats", district: "Kinondoni", regionName: "Dar es Salaam", longStayListing: listing })),
      findFirst: vi.fn(async () => ({ id: 9, ownerId: 3, type: "APARTMENT", title: "Sea View Flats", longStayListing: listing })),
    },
    longStayInspection: { findFirst: vi.fn(async () => ({ status: "PASSED", validUntil: new Date("2027-10-01T00:00:00Z"), reviewedAt: new Date() })) },
    longStayLandlordGrant: { findUnique: vi.fn(async () => ({ enabledAt: new Date(), pausedAt: null })) },
    longStayTenantProfile: { findUnique: vi.fn(async () => ({ status: "APPROVED", barredAt: null })) },
    systemSetting: { findUnique: vi.fn(async () => null) },
    user: { findUnique: vi.fn(async ({ where }: any) => ({ fullName: where.id === 3 ? "Mr Juma" : "Sarah", name: null })) },
    tenancy: { findMany: vi.fn(async () => []), updateMany: vi.fn(async () => ({ count: 1 })), findUnique: vi.fn(), findFirst: vi.fn(async () => null), count: vi.fn(async () => 0), create: vi.fn(async ({ data }: any) => ({ id: 1, ...data })) },
    tenancyEvent: { create: vi.fn() },
    ...extra,
  };
  return db;
}

beforeEach(() => {
  vi.stubEnv("LONG_STAY_OPEN", "1");
  vi.stubEnv("LONG_STAY_REQUIRE_INSPECTION", undefined);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("addMonths", () => {
  it("keeps the day, or the last day of a shorter month", () => {
    expect(addMonths("2027-01-01", 6)).toBe("2027-07-01");
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2026-12-15", 12)).toBe("2027-12-15");
  });
});

describe("checkOfferTerms", () => {
  const terms = { minTermMonths: 6, maxTermMonths: 12, availableFrom: "2026-12-01" };
  it("accepts a term and date inside the listing's rules", () => {
    expect(checkOfferTerms(terms, { moveInDate: "2027-01-01", termMonths: 6 }, TODAY)).toBe("2027-07-01");
  });
  it("refuses a short or long term, an early date, and a date beyond 60 days", () => {
    expect(() => checkOfferTerms(terms, { moveInDate: "2027-01-01", termMonths: 3 }, TODAY)).toThrow(/minimum/);
    expect(() => checkOfferTerms(terms, { moveInDate: "2027-01-01", termMonths: 18 }, TODAY)).toThrow(/longest/);
    expect(() => checkOfferTerms(terms, { moveInDate: "2026-11-25", termMonths: 6 }, TODAY)).toThrow(/from 2026-12-01/);
    expect(() => checkOfferTerms(terms, { moveInDate: "2027-02-15", termMonths: 6 }, TODAY)).toThrow(/60 days/);
  });
});

describe("createReservation", () => {
  const input = { tenantId: 20, propertyKey: "abcdefghijklmnopqrstu", moveInDate: "2027-01-01", termMonths: 6 };
  const NOW = new Date("2026-11-21T08:00:00Z");

  it("accepts the browser referral field and checks the displayed quote twice", async () => {
    const db = fakeDb();
    const shown = await quoteForHome(db, input.propertyKey, 6);
    expect(reserveSchema.safeParse({ property: input.propertyKey, termMonths: 6, moveInDate: input.moveInDate,
      salesPortfolioToken: null, quoteVersion: shown.quoteVersion }).success).toBe(true);
    await expect(createReservation(db, { ...input, quoteVersion: "0".repeat(64) }, TODAY, NOW)).rejects.toMatchObject({ code: "QUOTE_CHANGED" });
    const { tenancy } = await createReservation(db, { ...input, quoteVersion: shown.quoteVersion }, TODAY, new Date());
    db.property.findUnique.mockResolvedValue({ id: 9, ownerId: 3, status: "APPROVED", rentalMode: "LONG_STAY",
      longStayListing: { ...listing, monthlyRent: 5000 } });
    await expect(acceptOffer(db, tenancy, 3, TODAY)).rejects.toMatchObject({ code: "QUOTE_CHANGED" });
    expect(db.tenancy.updateMany).not.toHaveBeenCalled();
  });

  it("reserves at the listed terms, straight to the landlord's 24 hours", async () => {
    const db = fakeDb();
    const { tenancy } = await createReservation(db, input, TODAY, NOW);
    expect(tenancy.publicRef).toMatch(/^tn_/);
    expect(db.tenancy.create.mock.calls[0][0].data).toMatchObject({ status: "OFFERED", tenantId: 20, landlordId: 3, propertyId: 9, termMonths: 6, currency: "TZS", offeredAt: NOW });
    expect(db.tenancy.create.mock.calls[0][0].data.endDate).toEqual(new Date("2027-07-01T00:00:00Z"));
    expect(db.tenancyEvent.create.mock.calls[0][0].data).toMatchObject({ type: "RESERVATION_REQUESTED", toStatus: "OFFERED" });
    // A monthly-only home, or a nightly listing with an approved monthly add-on (section 16).
    expect((db.property.findFirst as any).mock.calls[0][0].where).toEqual({
      nrmsBookingKey: input.propertyKey,
      status: "APPROVED",
      OR: [{ rentalMode: "LONG_STAY", longStayListing: { is: { currency: "TZS" } } }, { rentalMode: "NIGHTLY", longStayListing: { is: { kind: "ADDON", addonStatus: "APPROVED", currency: "TZS" } } }],
    });
  });

  it("needs long stays open, a current inspection and a term the listing allows", async () => {
    await expect(createReservation(fakeDb({ longStayInspection: { findFirst: vi.fn(async () => null) } }), input, TODAY, NOW)).rejects.toThrow(/inspection/);
    await expect(createReservation(fakeDb(), { ...input, termMonths: 3 }, TODAY, NOW)).rejects.toThrow(/minimum/);
    delete process.env.LONG_STAY_OPEN;
    await expect(createReservation(fakeDb(), input, TODAY, NOW)).rejects.toMatchObject({ status: 403 });
  });

  it("blocks a new booking during a confirmed hold and allows future dates after an active lease", async () => {
    const db = fakeDb();
    const current = { moveInDate: new Date("2026-01-01"), endDate: new Date("2027-01-01") };
    db.tenancy.findMany.mockResolvedValueOnce([{ ...current, status: "ACCEPTED" }]);
    await expect(createReservation(db, input, TODAY, NOW)).rejects.toMatchObject({ status: 409, code: "HOME_RESERVED" });
    expect(db.tenancy.create).not.toHaveBeenCalled();
    db.tenancy.findMany.mockResolvedValueOnce([{ ...current, status: "ACTIVE" }]);
    await expect(createReservation(db, input, TODAY, NOW)).resolves.toMatchObject({ tenancy: { status: "OFFERED" } });
  });

  it("refuses the landlord's own home, a paused landlord, a duplicate, too many, and taken dates", async () => {
    await expect(createReservation(fakeDb(), { ...input, tenantId: 3 }, TODAY, NOW)).rejects.toMatchObject({ status: 403 });
    await expect(createReservation(fakeDb({ longStayLandlordGrant: { findUnique: vi.fn(async () => ({ pausedAt: new Date() })) } }), input, TODAY, NOW)).rejects.toMatchObject({ status: 409 });
    const dup = fakeDb();
    dup.tenancy.findFirst = vi.fn(async () => ({ publicRef: "tn_x" }));
    await expect(createReservation(dup, input, TODAY, NOW)).rejects.toMatchObject({ status: 409 });
    const many = fakeDb();
    many.tenancy.count = vi.fn(async () => 3);
    await expect(createReservation(many, input, TODAY, NOW)).rejects.toMatchObject({ status: 429 });
    const taken = fakeDb();
    taken.tenancy.findMany = vi.fn(async () => [{ moveInDate: new Date("2026-12-15T00:00:00Z"), endDate: new Date("2027-06-15T00:00:00Z") }]);
    await expect(createReservation(taken, input, TODAY, NOW)).rejects.toMatchObject({ status: 409 });
    expect(taken.tenancy.create).not.toHaveBeenCalled();
  });
});

describe("the landlord's 24 hours", () => {
  it("lapses unanswered reservations and closes clashing ones once one is confirmed", async () => {
    const now = new Date("2026-11-22T09:00:00Z");
    expect(reservationLapsed({ status: "OFFERED", offeredAt: new Date("2026-11-21T08:00:00Z") }, now)).toBe(true);
    expect(reservationLapsed({ status: "OFFERED", offeredAt: new Date("2026-11-21T10:00:00Z") }, now)).toBe(false);
    const db = fakeDb();
    db.tenancy.findMany = vi.fn(async () => [{ id: 5, status: "OFFERED", version: 0, tenantId: 21, landlordId: 3, propertyId: 9 }]);
    expect(await lapseUnansweredReservations(db, now)).toMatchObject([{ tenantId: 21, landlordId: 3, propertyId: 9 }]);
    expect(db.tenancy.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 5, status: "OFFERED" }, data: { status: "CANCELLED", cancelledBy: "SYSTEM" } });

    const clash = fakeDb();
    clash.tenancy.findMany = vi.fn(async () => [
      { id: 6, status: "OFFERED", version: 0, tenantId: 22, moveInDate: new Date("2027-03-01T00:00:00Z"), endDate: new Date("2027-09-01T00:00:00Z") },
      { id: 7, status: "OFFERED", version: 0, tenantId: 23, moveInDate: new Date("2027-08-01T00:00:00Z"), endDate: new Date("2028-02-01T00:00:00Z") },
    ]);
    const closed = await cancelClashingReservations(clash, { id: 1, propertyId: 9, moveInDate: new Date("2027-01-01T00:00:00Z"), endDate: new Date("2027-07-01T00:00:00Z") });
    expect(closed).toEqual([22]);
  });
});

describe("acceptOffer", () => {
  const offered = { id: 1, publicRef: "tn_abcdefghijklmnopqrstuv", propertyId: 9, tenantId: 20, status: "OFFERED", version: 3, moveInDate: new Date("2027-01-01T00:00:00Z"), termMonths: 6, currency: "TZS" };

  it("freezes the spec's money and the lease, computed on the server", async () => {
    const db = fakeDb();
    const result = await acceptOffer(db, offered, 3, TODAY);
    const data = db.tenancy.updateMany.mock.calls[0][0].data;
    expect(data).toMatchObject({ status: "ACCEPTED", currency: "TZS", monthlyRent: 4500, tenantFee: 1080, landlordCommission: 1350, bookingAmount: 5580, balanceDue: 22500, leaseVersion: LEASE_VERSION });
    expect(data.termsSnapshot.landlordPayout).toBe(3150);
    expect(data.leaseHash).toBe(result.leaseHash);
    expect(data.termsSnapshot.leaseText).toBe(buildLease(data.termsSnapshot.lease));
    expect(leaseTextOf({ termsSnapshot: data.termsSnapshot, leaseHash: data.leaseHash })).toContain("TZS 22,500");
  });

  it.each([
    ["FURNISHED", "furnished"],
    ["SEMI", "semi-furnished"],
    ["UNFURNISHED", "unfurnished"],
  ])("carries listing furnishing %s into the sample and accepted lease", async (furnished, label) => {
    const db = fakeDb();
    const property = await db.property.findUnique();
    property.longStayListing = { ...listing, furnished };
    db.property.findUnique.mockResolvedValue(property);
    const premises = `Premises\tSea View Flats, Kinondoni, Dar es Salaam, let ${label}`;

    const sample = await sampleLeaseText(db, {
      terms: rowToTerms(property.longStayListing), houseRules: null, landlordName: "Mr Juma",
      homeTitle: property.title, homeArea: "Kinondoni, Dar es Salaam", today: TODAY,
    });
    expect(sample.text.split("\n")).toContain(premises);

    await acceptOffer(db, offered, 3, TODAY);
    const snapshot = db.tenancy.updateMany.mock.calls[0][0].data.termsSnapshot;
    expect(snapshot.lease.furnished).toBe(furnished);
    expect(snapshot.leaseText.split("\n")).toContain(premises);
  });

  it("lists the supplied beds and items in the accepted lease, and says so when there are none", async () => {
    const accept = async (furnished: string) => {
      const db = fakeDb();
      const property = await db.property.findUnique();
      property.longStayListing = { ...listing, furnished };
      property.roomsSpec = [{ bookingMode: "ENTIRE_UNIT", bedrooms: [{ beds: { queen: 1 } }], otherAmenities: ["Sofa set", "Balcony"] }];
      db.property.findUnique.mockResolvedValue(property);
      await acceptOffer(db, offered, 3, TODAY);
      return db.tenancy.updateMany.mock.calls[0][0].data.termsSnapshot.leaseText.split("\n");
    };
    expect(await accept("FURNISHED")).toContain("Supplied by the Landlord\t1 queen bed, Sofa set");
    expect(await accept("UNFURNISHED")).toContain("Supplied by the Landlord\tFixed fittings only. The Tenant brings beds, furniture and appliances");
  });

  it("names what the tenant brings to a semi-furnished home", async () => {
    const db = fakeDb();
    const property = await db.property.findUnique();
    property.longStayListing = { ...listing, furnished: "SEMI" };
    property.roomsSpec = [{ bookingMode: "ENTIRE_UNIT", bedrooms: [{ beds: { queen: 1 }, tenantBrings: ["WARDROBE"] }], otherAmenities: ["Sofa set"], tenantBrings: ["TABLE"] }];
    db.property.findUnique.mockResolvedValue(property);
    await acceptOffer(db, offered, 3, TODAY);
    const lines = db.tenancy.updateMany.mock.calls[0][0].data.termsSnapshot.leaseText.split("\n");
    expect(lines).toContain("Supplied by the Landlord\t1 queen bed, Sofa set");
    expect(lines).toContain("Brought by the Tenant\tWardrobe, Dining table");
  });

  describe("on a monthly add-on (section 16)", () => {
    const addonListing = { ...listing, kind: "ADDON", addonStatus: "APPROVED", roomCode: "Studio", maxLeases: 1, turnoverDays: 2 };
    const addonDb = (bookings: any[]) => {
      const calls: string[] = [];
      const db = fakeDb({
        property: {
          findUnique: vi.fn(async () => ({ id: 9, ownerId: 3, status: "APPROVED", rentalMode: "NIGHTLY", title: "Nairobi Apartments", district: "Westlands", regionName: "Nairobi", roomsSpec: [{ code: "Studio", roomType: "Studio", rooms: 1 }], longStayListing: addonListing })),
        },
        booking: { findMany: vi.fn(async () => { calls.push("calendar"); return bookings; }) },
        propertyAvailabilityBlock: { findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), create: vi.fn(async () => { calls.push("block"); return {}; }) },
        $executeRaw: vi.fn(async () => { calls.push("lock"); return 0; }),
      });
      db.tenancy.updateMany = vi.fn(async () => { calls.push("accept"); return { count: 1 }; });
      return { db, calls };
    };
    const studioOffer = { ...offered, roomCode: "Studio" };

    it("locks the calendar, checks it, then accepts", async () => {
      const { db, calls } = addonDb([]);
      await acceptOffer(db, studioOffer, 3, TODAY);
      expect(calls.slice(0, 3)).toEqual(["lock", "calendar", "accept"]);
    });

    it("refuses when a nightly guest holds the room inside the lease", async () => {
      const { db } = addonDb([{ status: "CONFIRMED", checkIn: new Date("2027-03-01T00:00:00Z"), checkOut: new Date("2027-03-03T00:00:00Z"), roomCode: "Studio", roomsQty: 1 }]);
      await expect(acceptOffer(db, studioOffer, 3, TODAY)).rejects.toThrow(/2027-03-01/);
      expect(db.tenancy.updateMany).not.toHaveBeenCalled();
    });

    it("refuses a reservation made for a different room than the add-on now lets", async () => {
      const { db } = addonDb([]);
      await expect(acceptOffer(db, { ...offered, roomCode: "Penthouse" }, 3, TODAY)).rejects.toThrow(/room offered by the month changed/);
    });
  });

  it("refuses when the landlord's switch is off or there is no offer", async () => {
    await expect(acceptOffer(fakeDb({ longStayLandlordGrant: { findUnique: vi.fn(async () => null) } }), offered, 3, TODAY)).rejects.toMatchObject({ status: 403 });
    await expect(acceptOffer(fakeDb(), { ...offered, status: "ACCEPTED" }, 3, TODAY)).rejects.toMatchObject({ status: 409 });
  });

  it("refuses after the 24 hours to confirm, and without a current inspection", async () => {
    await expect(acceptOffer(fakeDb(), { ...offered, offeredAt: new Date(Date.now() - 25 * 3_600_000) }, 3, TODAY)).rejects.toThrow(/24 hours/);
    const db = fakeDb({ longStayInspection: { findFirst: vi.fn(async () => ({ status: "PASSED", validUntil: new Date("2026-11-01T00:00:00Z"), reviewedAt: new Date() })) } });
    await expect(acceptOffer(db, offered, 3, TODAY)).rejects.toThrow(/inspect/);
  });
});

describe("lease", () => {
  const input = {
    tenancyRef: "tn_x", tenantName: "Sarah", landlordName: "Mr Juma", homeTitle: "Sea View Flats", homeArea: "Kinondoni",
    moveInDate: "2027-01-01", endDate: "2027-07-01", termMonths: 6, upfrontMonths: 6, currency: "USD", monthlyRent: 4500,
    firstMonthViaNolsaf: 4500, tenantFee: 1080, balanceDue: 22500, securityDepositMonths: 1, noticePeriodDays: 30, furnished: "FURNISHED",
    utilities: { water: "INCLUDED", electricity: "TENANT" }, balanceMethods: ["BANK"], petsAllowed: false, maxOccupants: 4,
  };

  it("states the split, the balance at move-in and NoLSAF's role, with no em-dashes", () => {
    const text = buildLease(input);
    expect(text).toContain("USD 4,500");
    expect(text).toContain("USD 22,500");
    expect(text).toContain("NoLSAF is not a party to this Agreement");
    expect(text).not.toContain("—");
    expect(text).not.toContain("NOLSAF");
  });

  it("reads as a Tanzanian tenancy agreement with numbered clauses and particulars", () => {
    const text = buildLease(input);
    const lines = text.split("\n");
    expect(lines[0]).toBe("THE UNITED REPUBLIC OF TANZANIA");
    expect(text).toContain("Term\t6 months, from 1 January 2027 to 1 July 2027");
    expect(text).toContain("Paid to the Landlord at move-in\tUSD 22,500.00, by bank transfer");
    expect(text).toContain("Registration No. 0-000-011-671");
    expect(text).toContain("governed by the laws of the United Republic of Tanzania");
    expect(text).toContain("electronic signature under the Electronic Transactions Act");
    // Clauses run 1..24 in order, each once.
    const clauses = lines.filter((l) => /^\d+\.\s/.test(l)).map((l) => Number(l.split(".")[0]));
    expect(clauses).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    // Every cross-reference points at a clause that exists.
    for (const ref of text.matchAll(/clauses? (\d+)(?:\.(\d+))?/g)) expect(Number(ref[1])).toBeLessThanOrEqual(24);
  });

  it("reproduces the original 11c agreement from release 4f5f30c2a", () => {
    const record = { leaseVersion: "LS-2026.11c-draft", termsSnapshot: { lease: input },
      leaseHash: "bbadbfb60b78e92d6b8c6115c190a4cff744b8874f48807bb49445a1f32f1ca3" };
    expect(leaseTextOf(record)).toContain("Version LS-2026.11c-draft.");
    expect(leaseTextOf({ ...record, leaseVersion: "unknown" })).toBeNull();
    expect(leaseTextOf({ ...record, leaseHash: "0".repeat(64) })).toBeNull();
  });

  it("still opens a 12c agreement made before the tenant's own items were listed", () => {
    const text = buildLease({ ...input, supplied: ["Sofa set"] }).replace(LEASE_VERSION, "LS-2026.12c-draft");
    expect(leaseTextOf({ leaseVersion: "LS-2026.12c-draft", termsSnapshot: { lease: { ...input, supplied: ["Sofa set"] } }, leaseHash: leaseHash(text) })).toBe(text);
  });

  it("still opens a 12b agreement made before supplied items were listed", () => {
    const text = buildLease(input).replace(LEASE_VERSION, "LS-2026.12b-draft");
    expect(leaseTextOf({ leaseVersion: "LS-2026.12b-draft", termsSnapshot: { lease: input }, leaseHash: leaseHash(text) })).toBe(text);
  });

  it("uses the verified saved document without regenerating altered text", () => {
    const text = buildLease(input);
    const record = { leaseHash: leaseHash(text), leaseVersion: "archived" };
    expect(leaseTextOf({ ...record, termsSnapshot: { leaseText: text } })).toBe(text);
    expect(leaseTextOf({ ...record, termsSnapshot: { lease: input, leaseText: text + "!" }, leaseVersion: LEASE_VERSION })).toBeNull();
  });

  it("restores listing utility order only when the original fingerprint matches", () => {
    const utilities = { water: "INCLUDED", electricity: "TENANT", internet: "TENANT" };
    const reordered = { water: "INCLUDED", internet: "TENANT", electricity: "TENANT" };
    const record = { leaseHash: leaseHash(buildLease({ ...input, utilities })), termsSnapshot: { lease: { ...input, utilities: reordered } } };
    expect(leaseTextOf(record)).toBe(buildLease({ ...input, utilities }));
  });

  it("states no deposit and no balance plainly when there are none", () => {
    const text = buildLease({ ...input, securityDepositMonths: 0, upfrontMonths: 1, balanceDue: 0 });
    expect(text).toContain("Security deposit\tNone");
    expect(text).toContain("No security deposit is payable");
    expect(text).toContain("Paid to the Landlord at move-in\tNothing further");
    expect(text).toContain("5.4 Rent for each month of the Term after the prepaid period");
  });

  it("writes the chosen half-month or custom amount into the lease", () => {
    expect(buildLease({ ...input, currency: "TZS", monthlyRent: 800_000, securityDepositMonths: 0.5 }))
      .toContain("Security deposit\thalf a month of rent, TZS 400,000");
    expect(buildLease({ ...input, currency: "TZS", monthlyRent: 800_000, securityDepositMonths: 0, securityDepositAmount: 350_000 }))
      .toContain("Security deposit\tFixed amount, TZS 350,000");
  });

  it("is refused when the stored hash does not match the text", () => {
    expect(leaseTextOf({ termsSnapshot: { lease: input }, leaseHash: leaseHash(buildLease(input)) })).not.toBeNull();
    expect(leaseTextOf({ termsSnapshot: { lease: input }, leaseHash: "0".repeat(64) })).toBeNull();
  });
});

describe("acceptLease", () => {
  const input = {
    tenancyRef: "tn_x", tenantName: "Sarah", landlordName: "Mr Juma", homeTitle: "Sea View Flats", homeArea: "",
    moveInDate: "2027-01-01", endDate: "2027-07-01", termMonths: 6, upfrontMonths: 6, currency: "TZS", monthlyRent: 4500,
    firstMonthViaNolsaf: 4500, tenantFee: 1080, balanceDue: 22500, securityDepositMonths: 0, noticePeriodDays: 30, furnished: "FURNISHED",
    utilities: {}, balanceMethods: ["BANK"], petsAllowed: null, maxOccupants: null,
  };
  const hash = leaseHash(buildLease(input));
  const accepted = { id: 1, status: "ACCEPTED", version: 4, currency: "TZS", leaseHash: hash, leaseVersion: LEASE_VERSION, termsSnapshot: { lease: input }, tenantLeaseAcceptedAt: null, landlordLeaseAcceptedAt: null };

  it("needs the exact text's hash", async () => {
    await expect(acceptLease(fakeDb(), accepted, "TENANT", 20, "f".repeat(64))).rejects.toMatchObject({ status: 409 });
  });

  it("needs a verified tenant ID", async () => {
    const db = fakeDb({ longStayTenantProfile: { findUnique: vi.fn(async () => ({ status: "PENDING" })) } });
    await expect(acceptLease(db, accepted, "TENANT", 20, hash)).rejects.toThrow(/still checking/);
  });

  it("opens the 48-hour payment window once both sides accepted", async () => {
    const db = fakeDb();
    const now = new Date("2026-11-21T10:00:00Z");
    db.tenancy.findUnique = vi.fn(async () => ({ ...accepted, version: 5, tenantLeaseAcceptedAt: now, landlordLeaseAcceptedAt: now }));
    const result = await acceptLease(db, { ...accepted, tenantLeaseAcceptedAt: now }, "LANDLORD", 3, hash, now);
    expect(result.bothAccepted).toBe(true);
    const move = db.tenancy.updateMany.mock.calls[1][0];
    expect(move.data).toMatchObject({ status: "AWAITING_PAYMENT", paymentDueAt: new Date("2026-11-23T10:00:00Z") });
  });

  it("cannot be accepted twice by the same side", async () => {
    await expect(acceptLease(fakeDb(), { ...accepted, tenantLeaseAcceptedAt: new Date() }, "TENANT", 20, hash)).rejects.toThrow(/already/);
  });
});

describe("living rules in the lease", () => {
  it("turns the listing's common rules into lease sentences", () => {
    expect(leaseRulesFrom({ smokingPolicy: "outside", overnightGuests: "limited", overnightNights: 5, quietHours: "22:00 to 06:00", other: "  Gate   closes at 23:00 " })).toEqual([
      "No smoking inside the home; smoking outside is allowed.",
      "Overnight visitors up to 5 nights a month in total, within the maximum number of occupants.",
      "Quiet hours: 22:00 to 06:00.",
      "Gate closes at 23:00.",
    ]);
    expect(leaseRulesFrom(null)).toEqual([]);
    expect(houseRulesOf(JSON.stringify({ houseRules: { smokingPolicy: "none" } }))).toEqual(["No smoking anywhere in the home or the compound."]);
    expect(houseRulesOf("not json")).toEqual([]);
  });

  it("always carries the standard rules, and the landlord's own only when set", () => {
    const base = {
      tenancyRef: "tn_x", tenantName: "Sarah", landlordName: "Mr Juma", homeTitle: "Sea View Flats", homeArea: "",
      moveInDate: "2027-01-01", endDate: "2027-07-01", termMonths: 6, upfrontMonths: 6, currency: "TZS", monthlyRent: 4500,
      firstMonthViaNolsaf: 4500, tenantFee: 1080, balanceDue: 22500, securityDepositMonths: 1, noticePeriodDays: 30, furnished: "FURNISHED",
      utilities: {}, balanceMethods: ["BANK"], petsAllowed: false, maxOccupants: 4,
    };
    const plain = buildLease(base);
    expect(plain).toContain("11. Living rules");
    expect(plain).toContain("let the Premises or any room by the night");
    expect(plain).toContain("at least 24 hours' notice");
    expect(plain).toContain("(a) No rules in addition to this Agreement.");
    const ruled = buildLease({ ...base, houseRules: ["No overnight visitors.", "Quiet hours: 22:00 to 06:00."] });
    expect(ruled).toContain("(a) No overnight visitors.\n(b) Quiet hours: 22:00 to 06:00.");
    expect(ruled).not.toContain("No rules in addition");
    expect(plain).not.toContain("—");
  });

  it("names the one room when a room of a nightly listing is let, and leaves whole-home leases word for word", () => {
    const base = {
      tenancyRef: "tn_x", tenantName: "Sarah", landlordName: "Mr Juma", homeTitle: "Sea View Flats", homeArea: "Kinondoni",
      moveInDate: "2027-01-01", endDate: "2027-07-01", termMonths: 6, upfrontMonths: 1, currency: "TZS", monthlyRent: 900_000,
      firstMonthViaNolsaf: 900_000, tenantFee: 50_000, balanceDue: 0, securityDepositMonths: 1, noticePeriodDays: 30, furnished: "FURNISHED",
      utilities: { water: "INCLUDED", electricity: "TENANT" }, balanceMethods: ["MOBILE_MONEY"], petsAllowed: false, maxOccupants: 2,
    };
    const whole = buildLease(base);
    expect(buildLease({ ...base, roomLet: undefined })).toBe(whole);
    expect(whole).toContain("Premises\tSea View Flats, Kinondoni, let furnished");
    expect(whole).not.toContain("2.3 ");

    const room = buildLease({ ...base, roomLet: "Studio" });
    expect(room).toContain("Premises\tOne Studio room (or unit) at Sea View Flats, Kinondoni, assigned by the Landlord at move-in, let furnished");
    expect(room).toContain("2.3 The Premises are one room");
    expect(room).toContain("shall not move the Tenant to another room");
    expect(room).toContain("2.4 The Tenant may use the entrances");
    expect(room).toContain("Rooms let to other people are not part of the Premises.");
    expect(room).toContain("2.5 Where a utility payable by the Tenant is not separately metered");
    expect(room).not.toContain("—");
  });
});
