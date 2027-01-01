import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addonLivingRulesRefusal, addonRoomRefusal, reviewAddon, saveAddon, submitAddon, turnOffAddon, updateAddonSettings, withdrawAddon } from "./addon.js";
import { monthlyChecks } from "./inspection.js";
import { livingRulesFor } from "./offerService.js";
import { furnishingInventoryRefusal, termsToRow, validateRentalMode } from "./listing.js";
import { furnishingReview, furnitureFacts, suppliedItems, tenantItems } from "./furnishing.js";
import { addonContext, addonLineFor, addonLines, monthlyPriorityRefusal, termsForLine } from "./leaseBlock.js";

// The terms below say "furnished", so every sample home supplies its beds.
const ROOMS = [
  { code: "Studio", roomType: "Studio", rooms: 3, bookingMode: "ROOM", beds: { queen: 1 } },
  { code: "Penthouse", roomType: "Penthouse", rooms: 1, bookingMode: "ROOM", beds: { king: 1 } },
];
const WHOLE = [{ code: "Apartment", roomType: "Apartment", rooms: 1, bookingMode: "ENTIRE_UNIT" }];

const TERMS = {
  monthlyRent: 1_200_000, currency: "TZS", minTermMonths: 3, upfrontMonths: 3, furnished: "FURNISHED",
  utilities: { water: "INCLUDED", electricity: "TENANT", internet: "INCLUDED", security: "INCLUDED", serviceCharge: "INCLUDED" },
  securityDepositMonths: 1, noticePeriodDays: 30, balanceMethods: ["MOBILE_MONEY"], residencyRules: { petsAllowed: false, maxOccupants: 2, smokingPolicy: "outside", overnightGuests: "limited", overnightNights: 5 },
  availableFrom: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
};

import { addonInventoryRefusal } from "./addon.js";
import { listingPhotos } from "./monthlyPhotos.js";

const PHOTO = "https://res.cloudinary.com/nolsaf/image/upload/v1/properties/monthly/";
const album = (roomCode: string | null) => ({ roomCode, photos: ["BEDROOM", "BATHROOM", "KITCHEN"].map(area => ({ url: `${PHOTO}${roomCode}-${area}.jpg`, area })) });
/** The sample terms with the photos every home let by the month must show. */
const shown = (...codes: string[]) => ({ ...TERMS, residencyRules: { ...TERMS.residencyRules, monthlyPhotos: codes.map(album) } });

it("protects the monthly room on ordinary nightly edits", () => {
  const addon = { kind: "ADDON", roomCode: "Studio", maxLeases: 1 };
  expect(addonInventoryRefusal(addon, ROOMS, [], "APARTMENT")).toBeTruthy();
  expect(addonInventoryRefusal(addon, ROOMS, ROOMS.map(r => ({ ...r, price: 55 })), "APARTMENT")).toBeNull();
  expect(addonInventoryRefusal(addon, ROOMS, ROOMS.map(r => ({ ...r, rooms: 1 })), "APARTMENT")).toBeTruthy();
});

const property = { id: 9, ownerId: 3, type: "APARTMENT", status: "APPROVED", rentalMode: "NIGHTLY", roomsSpec: ROOMS, title: "Nairobi Apartments" };

function fakeDb(existing: any = null, held: any[] = []) {
  let row = existing;
  const db: any = {
    longStayLandlordGrant: { findUnique: vi.fn(async () => ({ enabledAt: new Date(), pausedAt: null })) },
    longStayListing: {
      findUnique: vi.fn(async () => row),
      create: vi.fn(async ({ data }: any) => (row = { ...data })),
      update: vi.fn(async ({ data }: any) => (row = { ...row, ...data })),
      updateMany: vi.fn(async ({ data }: any) => { row = { ...row, ...data }; return { count: 1 }; }),
      delete: vi.fn(async () => { row = null; }),
    },
    property: { findUnique: vi.fn(async () => ({ ...property, longStayListing: row })) },
    tenancy: {
      findMany: vi.fn(async ({ where }: any) => (where.status === "OFFERED" ? [] : held)),
      findFirst: vi.fn(async () => null),
      findUnique: vi.fn(async () => null),
      count: vi.fn(async () => 0),
    },
    propertyAvailabilityBlock: { findUnique: vi.fn(async () => null) },
    booking: { count: vi.fn(async () => 0) },
  };
  return { db, current: () => row };
}

beforeEach(() => { vi.stubEnv("LONG_STAY_OPEN", "1"); vi.stubEnv("CLOUDINARY_CLOUD_NAME", "nolsaf"); });
afterEach(() => { vi.unstubAllEnvs(); });

describe("addonRoomRefusal on a listing of identical units", () => {
  const UNITS = [{ code: "TwoBed", roomType: "2-bedroom apartment", rooms: 3, bookingMode: "ENTIRE_UNIT", unitStyle: "UNIT" }];
  it("lets one unit monthly and keeps the others for nightly guests, but never the whole building at once", () => {
    expect(addonRoomRefusal(UNITS, "TwoBed", 1)).toBeNull();
    expect(addonRoomRefusal(UNITS, "TwoBed", 3)).toBeNull();
    expect(addonRoomRefusal(UNITS, "TwoBed", 4)).toMatch(/at most 3/);
    expect(addonRoomRefusal(UNITS, null, 1)).toMatch(/Choose which room/);
  });
});

describe("addonRoomRefusal", () => {
  it("needs a real room with enough of it, or the whole place on a whole-home set-up", () => {
    expect(addonRoomRefusal(ROOMS, "Studio", 3)).toBeNull();
    expect(addonRoomRefusal(ROOMS, "Studio", 4)).toMatch(/at most 3/);
    expect(addonRoomRefusal(ROOMS, "Garden", 1)).toMatch(/Choose one/);
    expect(addonRoomRefusal(ROOMS, null, 1)).toMatch(/Choose which room/);
    expect(addonRoomRefusal(WHOLE, null, 1)).toBeNull();
    expect(addonRoomRefusal(WHOLE, null, 2)).toMatch(/one tenant/);
  });
});

describe("saveAddon", () => {
  const input = { terms: shown("Studio"), roomCode: "Studio", maxLeases: 2, turnoverDays: 2, monthlyPriority: false };

  it("saves a draft add-on on a live nightly listing without touching the listing", async () => {
    const { db, current } = fakeDb();
    await saveAddon(db, property, 3, input);
    expect(current()).toMatchObject({ kind: "ADDON", addonStatus: "DRAFT", roomCode: "Studio", maxLeases: 2, turnoverDays: 2 });
    expect(db.property.update).toBeUndefined();
  });

  it("refuses another owner's listing, a listing not yet live and a monthly-only home", async () => {
    await expect(saveAddon(fakeDb().db, property, 4, input)).rejects.toMatchObject({ status: 404 });
    await expect(saveAddon(fakeDb().db, { ...property, status: "PENDING" }, 3, input)).rejects.toThrow(/once the nightly listing is live/);
    await expect(saveAddon(fakeDb().db, { ...property, rentalMode: "LONG_STAY" }, 3, input)).rejects.toThrow(/by the month only/);
  });

  it("sends an approved add-on back to review when the money changes, not when only the turnover does", async () => {
    const approved = { ...termsToRow(shown("Studio") as any), kind: "ADDON", addonStatus: "APPROVED", roomCode: "Studio", maxLeases: 2, turnoverDays: 2, monthlyPriority: false };
    const same = fakeDb({ ...approved });
    await saveAddon(same.db, property, 3, { ...input, turnoverDays: 4 });
    expect(same.current().addonStatus).toBe("APPROVED");

    const changed = fakeDb({ ...approved });
    const { resubmitted } = await saveAddon(changed.db, property, 3, { ...input, terms: { ...shown("Studio"), monthlyRent: 1_500_000 } });
    expect(changed.current().addonStatus).toBe("PENDING");
    expect(resubmitted).toBe(true);
  });

  it("keeps the room while a lease runs on it", async () => {
    const approved = { ...termsToRow(shown("Studio") as any), kind: "ADDON", addonStatus: "APPROVED", roomCode: "Studio", maxLeases: 2, turnoverDays: 2 };
    const { db } = fakeDb(approved, [{ id: 1, roomCode: "Studio" }]);
    await expect(saveAddon(db, property, 3, { ...input, terms: shown("Penthouse"), roomCode: "Penthouse", maxLeases: 1 })).rejects.toThrow(/lease is running/);
  });
});

describe("what furnished, semi-furnished and unfurnished promise", () => {
  const home = (...bedrooms: any[]) => [{ code: "A", bookingMode: "ENTIRE_UNIT", bedrooms, otherAmenities: [] as string[] }], seated = (...bedrooms: any[]) => [{ ...home(...bedrooms)[0], otherAmenities: ["Sofa set"] }], bed = { beds: { queen: 1 } }, bare = { beds: {} };
  it("wants a bed in every bedroom of a furnished home", () => {
    expect(furnishingInventoryRefusal(seated(bed, bed), "FURNISHED")).toBeNull();
    expect(furnishingInventoryRefusal(home(bed, bare), "FURNISHED")).toMatch(/every bedroom/);
  });
  it("wants something supplied in a semi-furnished home, and no beds in an unfurnished one", () => {
    expect(furnishingInventoryRefusal(home(bed, bare), "SEMI")).toBeNull();
    expect(furnishingInventoryRefusal(home(bare), "SEMI")).toMatch(/at least one/);
    expect(furnishingInventoryRefusal([{ ...home(bare)[0], otherAmenities: ["Refrigerator"] }], "SEMI")).toBeNull();
    expect(furnishingInventoryRefusal(home(bare), "UNFURNISHED")).toBeNull();
    expect(furnishingInventoryRefusal(home(bed), "UNFURNISHED")).toMatch(/cannot list supplied beds/);
  });
  it("asks a semi-furnished home to answer every main item once it has started answering", () => {
    const semi = (over: any = {}) => [{ code: "A", bookingMode: "ENTIRE_UNIT", otherAmenities: ["Private kitchen", "Stove", "Wardrobes"], tenantBrings: ["SEATING", "TABLE", "FRIDGE"],
      bedrooms: [{ name: "Main", beds: { queen: 1 }, wardrobe: true, tenantBrings: [] }, { name: "Small", beds: {}, tenantBrings: ["BED", "WARDROBE"] }], ...over }];
    expect(furnishingInventoryRefusal(semi(), "SEMI")).toBeNull();
    expect(suppliedItems(semi(), "SEMI", "A")).toEqual(["1 queen bed", "1 wardrobe", "Stove"]);
    expect(tenantItems(semi(), "SEMI", "A")).toEqual(["Bed for Small", "Wardrobe for Small", "Sofa or chairs", "Dining table", "Fridge"]);
    expect(furnishingInventoryRefusal(semi({ tenantBrings: ["SEATING", "TABLE"] }), "SEMI")).toMatch(/tenant brings it: fridge/);
    expect(furnishingInventoryRefusal(semi({ bedrooms: [{ name: "Small", beds: {}, tenantBrings: ["BED"] }] }), "SEMI")).toMatch(/wardrobe in Small/);
    // Never asked: nothing is claimed, and only one main item is needed.
    expect(furnishingInventoryRefusal(semi({ tenantBrings: undefined }), "SEMI")).toBeNull();
    expect(tenantItems(semi({ tenantBrings: undefined }), "SEMI", "A")).toBeUndefined();
    expect(tenantItems(semi(), "FURNISHED", "A")).toBeUndefined();
  });
  it("shows the admin every bedroom and every listed item, with nothing dropped", () => {
    const spec = [{ code: "A", roomType: "Two bedroom", roomsCount: 2, bookingMode: "ENTIRE_UNIT", maxGuestsPerUnit: 4, bathItems: ["Shower"],
      otherAmenities: ["Private kitchen", "Stove", "Balcony", "Hand-carved mask"], tenantBrings: ["SEATING", "TABLE", "FRIDGE"],
      bedrooms: [{ name: "Main", beds: { queen: 1 }, sleeps: 2, wardrobe: true }, { name: "Small", beds: {}, tenantBrings: ["BED", "WARDROBE"] }] }];
    const { homes: [home], refusal } = furnishingReview(spec, "SEMI", undefined, [{ roomCode: null, items: ["Generator"] }]);
    expect(refusal).toBeNull();
    expect(home).toMatchObject({ name: "Two bedroom", count: 2, whole: true, sleeps: 4, bathroom: ["Shower"], brings: tenantItems(spec, "SEMI", "A") });
    expect(home.bedrooms).toEqual([
      { name: "Main", sleeps: 2, beds: "1 queen", bed: "STAYS", wardrobe: "STAYS" },
      { name: "Small", sleeps: null, beds: null, bed: "TENANT", wardrobe: "TENANT" }]);
    for (const item of [...spec[0].otherAmenities, "Generator"]) expect([...home.supplied, ...home.fixed]).toContain(item);
    // A label the list contradicts is said, and the item that breaks it is still visible.
    const bare = furnishingReview([{ ...spec[0], tenantBrings: undefined, bedrooms: [{ beds: {} }] }], "UNFURNISHED");
    expect(bare.refusal).toMatch(/Remove Stove/);
    expect(bare.homes[0].fixed).toContain("Stove");
    // Built-in wardrobes stay, so the tenant is not said to bring one.
    const fitted = furnishingReview([{ ...spec[0], otherAmenities: ["Built-in wardrobes"], bedrooms: [{ beds: {} }] }], "UNFURNISHED");
    expect(bare.homes[0].bedrooms[0]).toMatchObject({ bed: "TENANT", wardrobe: "TENANT" });
    expect(fitted.homes[0].bedrooms[0]).toMatchObject({ bed: "TENANT", wardrobe: "BUILT_IN" });
  });
  it("lets a supplied item win over an old tenant answer, and does not count built-in wardrobes", () => {
    const room = { code: "R", bookingMode: "ROOM", beds: {}, otherAmenities: ["Table"], tenantBrings: ["BED", "WARDROBE", "SEATING", "TABLE"] };
    expect(furnishingInventoryRefusal([room], "SEMI")).toBeNull();
    expect(tenantItems([room], "SEMI", "R")).toEqual(["Bed", "Wardrobe", "Sofa or chairs"]);
    expect(furnishingInventoryRefusal([{ ...home(bare)[0], otherAmenities: ["Built-in wardrobes", "Wardrobes"] }], "SEMI")).toMatch(/at least one main item/);
    expect(tenantItems([{ ...home({ beds: {}, tenantBrings: ["BED"] }, { beds: {}, tenantBrings: ["BED"] })[0], tenantBrings: [] }], "SEMI", "A")).toEqual(["Beds for all bedrooms"]);
  });
  it("looks only at the rooms let by the month", () => {
    const two = [seated(bed)[0], { ...home(bare)[0], code: "B" }];
    expect(furnishingInventoryRefusal(two, "FURNISHED", ["A"])).toBeNull();
    expect(furnishingInventoryRefusal(two, "FURNISHED", ["B"])).toMatch(/every bedroom/);
  });
  it("wants seating in a furnished home, and a stove when it has its own kitchen, but only a bed in a single room", () => {
    const at = (...otherAmenities: string[]) => [{ ...home(bed)[0], otherAmenities }];
    expect(furnishingInventoryRefusal(at(), "FURNISHED")).toMatch(/somewhere to sit/);
    expect(furnishingInventoryRefusal(at("3 seater sofa", "Private kitchen"), "FURNISHED")).toMatch(/cook on/);
    expect(furnishingInventoryRefusal(at("3 seater sofa", "Private kitchen", "Gas cooker"), "FURNISHED")).toBeNull();
    expect(furnishingInventoryRefusal([{ code: "R", bookingMode: "ROOM", beds: { queen: 1 } }], "FURNISHED")).toBeNull();
  });
  it("keeps every supplied item out of an unfurnished home, however it is typed", () => {
    for (const item of ["TV", " refrigerator ", "sofa set", "Washing machine", "Plastic chairs"]) {
      expect(furnishingInventoryRefusal([{ ...home(bare)[0], otherAmenities: [item] }], "UNFURNISHED")).toMatch(/fixed fittings only/);
    }
    expect(furnishingInventoryRefusal([{ ...home(bare)[0], otherAmenities: ["Built-in wardrobes", "Dining area", "Sink and worktop"] }], "UNFURNISHED")).toBeNull();
  });
  it("counts the items added for monthly tenants, for their own room only", () => {
    expect(furnishingInventoryRefusal(home(bed), "FURNISHED", ["A"], [{ roomCode: "A", items: ["Sofa set"] }])).toBeNull();
    expect(furnishingInventoryRefusal(home(bed), "FURNISHED", ["A"], [{ roomCode: "B", items: ["Sofa set"] }])).toMatch(/somewhere to sit/);
  });
  it("lists what one tenant receives", () => {
    const spec = [{ ...home({ beds: { queen: 1 } }, { beds: { twin: 2 } })[0], otherAmenities: ["Sofa set", "Balcony", "Stove", "sofa set"] }, { ...home(bed)[0], code: "B" }];
    expect(suppliedItems(spec, "FURNISHED", "A", [{ roomCode: "A", items: ["TV"] }])).toEqual(["1 queen bed", "2 twin beds", "Sofa set", "Stove", "TV"]);
    expect(suppliedItems(spec, "UNFURNISHED", "A")).toEqual([]);
  });
  it("stops a room edit that takes the promised beds away, but never traps a listing that was already short", () => {
    const addon = { kind: "ADDON", furnished: "FURNISHED", roomCode: "Studio", maxLeases: 1 };
    const bedless = ROOMS.map(({ beds: _beds, ...room }) => room);
    expect(addonInventoryRefusal(addon, ROOMS, bedless, "APARTMENT")).toMatch(/bed in every bedroom/);
    expect(addonInventoryRefusal(addon, bedless, bedless, "APARTMENT")).toBeNull();
  });
  it("checks again when the owner submits and when NoLSAF approves", async () => {
    const bedless = { ...property, roomsSpec: ROOMS.map(({ beds: _beds, ...room }) => room) };
    const row = { ...termsToRow(TERMS as any), kind: "ADDON", roomCode: "Studio", maxLeases: 1, turnoverDays: 2 };
    const draft = fakeDb({ ...row, addonStatus: "DRAFT" });
    await expect(submitAddon(draft.db, bedless, 3)).rejects.toThrow(/every bedroom/);
    expect(draft.current().addonStatus).toBe("DRAFT");
    const pending = fakeDb({ ...row, addonStatus: "PENDING" });
    pending.db.property.findUnique.mockResolvedValue({ ...bedless, services: null });
    await expect(reviewAddon(pending.db, 9, "APPROVE", null)).rejects.toThrow(/every bedroom/);
    expect(pending.current().addonStatus).toBe("PENDING");
  });
  it("keeps an unfinished draft, but never takes the furniture away from an approved add-on", async () => {
    const empty = { ...property, roomsSpec: ROOMS.map(({ beds: _beds, ...room }) => room) };
    const input = { terms: shown("Studio"), roomCode: "Studio", maxLeases: 1, turnoverDays: 2, monthlyPriority: false };
    const draft = fakeDb();
    await saveAddon(draft.db, empty, 3, input);
    await expect(submitAddon(draft.db, empty, 3)).rejects.toThrow(/every bedroom/);
    const live = fakeDb({ ...termsToRow(shown("Studio") as any), kind: "ADDON", addonStatus: "APPROVED", roomCode: "Studio", maxLeases: 1, turnoverDays: 2 });
    await expect(saveAddon(live.db, empty, 3, input)).rejects.toThrow(/every bedroom/);
  });
  it("tells the owner's window what a home already has", () => {
    expect(furnitureFacts([{ ...home(bed, bare)[0], otherAmenities: ["Private kitchen", "Dining table"] }], "A")).toEqual({ whole: true, kitchen: true, beds: "SOME", has: ["TABLE"] });
    expect(furnitureFacts(ROOMS, "Studio")).toEqual({ whole: false, kitchen: false, beds: "ALL", has: [] });
  });
});

describe("several unit types let by the month", () => {
  const TYPES = [
    { code: "ThreeBed", roomType: "3-bedroom apartment", rooms: 4, bookingMode: "ENTIRE_UNIT", unitStyle: "UNIT", bedrooms: [{ beds: { king: 1 } }, { beds: { queen: 1 } }, { beds: { twin: 2 } }], otherAmenities: ["Sofa set"] },
    { code: "TwoBed", roomType: "2-bedroom apartment", rooms: 2, bookingMode: "ENTIRE_UNIT", unitStyle: "UNIT", bedrooms: [{ beds: { king: 1 } }, { beds: { twin: 2 } }], otherAmenities: ["Sofa set"] },
  ];
  const listing = { ...property, roomsSpec: TYPES };
  const both = { terms: shown("ThreeBed", "TwoBed"), rooms: [{ roomCode: "ThreeBed", maxLeases: 4, monthlyRent: 1_500_000 }, { roomCode: "TwoBed", maxLeases: 2, monthlyRent: null }], roomCode: null, maxLeases: 1, turnoverDays: 2, monthlyPriority: false };

  it("reviews monthly-only amenities per type and rejects invalid selections", async () => {
    const approved = { ...termsToRow(shown("ThreeBed", "TwoBed") as any), kind: "ADDON", addonStatus: "APPROVED", roomCode: "ThreeBed", maxLeases: 4, addonRooms: both.rooms, turnoverDays: 2 };
    const request = (roomCode: string, items: string[]) => ({ ...both, terms: { ...TERMS, residencyRules: {
      ...shown("ThreeBed", "TwoBed").residencyRules, monthlyAmenities: [{ roomCode, items }],
    } } });
    const { db, current } = fakeDb(approved);
    await saveAddon(db, listing, 3, request("TwoBed", ["Own LUKU meter", "CCTV"]));
    expect(current().addonStatus).toBe("PENDING");
    expect(current().residencyRules.monthlyAmenities).toEqual([{ roomCode: "TwoBed", items: ["Own LUKU meter", "CCTV"] }]);
    await expect(saveAddon(fakeDb().db, listing, 3, request("Garden", ["CCTV"]))).rejects.toThrow(/monthly unit type/);
    await expect(saveAddon(fakeDb().db, listing, 3, request("TwoBed", ["Free rent"]))).rejects.toThrow();
  });

  it("saves every type with its own count and rent; roomCode mirrors the first", async () => {
    const { db, current } = fakeDb();
    await saveAddon(db, listing, 3, both);
    expect(current()).toMatchObject({ roomCode: "ThreeBed", maxLeases: 4 });
    expect(addonLines(current())).toEqual([
      { roomCode: "ThreeBed", maxLeases: 4, monthlyRent: 1_500_000 },
      { roomCode: "TwoBed", maxLeases: 2, monthlyRent: null },
    ]);
  });

  it("refuses more than a type has, a type listed twice, or a type that is not on the listing", async () => {
    await expect(saveAddon(fakeDb().db, listing, 3, { ...both, rooms: [{ roomCode: "TwoBed", maxLeases: 3 }] })).rejects.toThrow(/at most 2/);
    await expect(saveAddon(fakeDb().db, listing, 3, { ...both, rooms: [{ roomCode: "TwoBed", maxLeases: 1 }, { roomCode: "twobed", maxLeases: 1 }] })).rejects.toThrow(/once/);
    await expect(saveAddon(fakeDb().db, listing, 3, { ...both, rooms: [{ roomCode: "Garden", maxLeases: 1 }] })).rejects.toThrow(/Choose one/);
  });

  it("reads an add-on saved before types as one type", () => {
    expect(addonLines({ roomCode: "Studio", maxLeases: 2, addonRooms: null })).toEqual([{ roomCode: "Studio", maxLeases: 2, monthlyRent: null }]);
    expect(addonLines({ roomCode: null, addonRooms: null })).toBeNull();
  });

  it("checks each type on its own count, and refuses a type that is not let monthly", () => {
    const p = { id: 9, rentalMode: "NIGHTLY", longStayListing: { kind: "ADDON", roomCode: "ThreeBed", maxLeases: 4, addonRooms: both.rooms } };
    expect(addonContext(p, "TwoBed")).toEqual({ propertyId: 9, roomCode: "TwoBed", maxLeases: 2 });
    expect(addonContext(p, "ThreeBed")).toEqual({ propertyId: 9, roomCode: "ThreeBed", maxLeases: 4 });
    expect(addonContext(p, "Penthouse")?.maxLeases).toBe(0);
    expect(termsForLine({ monthlyRent: 1_200_000 }, addonLineFor(p.longStayListing, "ThreeBed")).monthlyRent).toBe(1_500_000);
    expect(termsForLine({ monthlyRent: 1_200_000 }, addonLineFor(p.longStayListing, "TwoBed")).monthlyRent).toBe(1_200_000);
  });

  it("keeps a type, and room for its leases, while leases run on it", async () => {
    const approved = { ...termsToRow(shown("ThreeBed", "TwoBed") as any), kind: "ADDON", addonStatus: "APPROVED", roomCode: "ThreeBed", maxLeases: 4, addonRooms: both.rooms, turnoverDays: 2 };
    const held = [{ id: 1, roomCode: "TwoBed" }, { id: 2, roomCode: "TwoBed" }];
    await expect(saveAddon(fakeDb(approved, held).db, listing, 3, { ...both, terms: shown("ThreeBed"), rooms: [both.rooms[0]] })).rejects.toThrow(/2-bedroom apartment/);
    await expect(saveAddon(fakeDb(approved, held).db, listing, 3, { ...both, rooms: [both.rooms[0], { roomCode: "TwoBed", maxLeases: 1 }] })).rejects.toThrow(/below the leases already running/);
    await expect(saveAddon(fakeDb(approved, held).db, listing, 3, { ...both, rooms: [{ roomCode: "ThreeBed", maxLeases: 1 }, both.rooms[1]] })).resolves.toBeTruthy();
  });

  it("sends a live add-on back to review when a type's rent changes", async () => {
    const approved = { ...termsToRow(shown("ThreeBed", "TwoBed") as any), kind: "ADDON", addonStatus: "APPROVED", roomCode: "ThreeBed", maxLeases: 4, addonRooms: both.rooms, turnoverDays: 2, monthlyPriority: false };
    const same = fakeDb({ ...approved });
    await saveAddon(same.db, listing, 3, both);
    expect(same.current().addonStatus).toBe("APPROVED");
    const changed = fakeDb({ ...approved });
    await saveAddon(changed.db, listing, 3, { ...both, rooms: [{ ...both.rooms[0], monthlyRent: 1_600_000 }, both.rooms[1]] });
    expect(changed.current().addonStatus).toBe("PENDING");
  });

  it("keeps nightly guests to 60 days ahead on every monthly type, and leaves the others alone", () => {
    const l = { kind: "ADDON", addonStatus: "APPROVED", monthlyPriority: true, roomCode: "ThreeBed", addonRooms: [both.rooms[1]] };
    const far = new Date(Date.now() + 120 * 86_400_000);
    expect(monthlyPriorityRefusal(l, { checkOut: far, roomCode: "TwoBed" }, TYPES)).toBeTruthy();
    expect(monthlyPriorityRefusal(l, { checkOut: far, roomCode: "ThreeBed" }, TYPES)).toBeNull();
  });
});

describe("living rules of an add-on", () => {
  beforeEach(() => { process.env.LONG_STAY_OPEN = "1"; });
  afterEach(() => { delete process.env.LONG_STAY_OPEN; });

  it("needs smoking and overnight visitors before it goes to NoLSAF", async () => {
    expect(addonLivingRulesRefusal({ petsAllowed: false, maxOccupants: 2 })).toMatch(/smoking and overnight visitors/);
    expect(addonLivingRulesRefusal({ smokingPolicy: "none" })).toMatch(/overnight visitors/);
    expect(addonLivingRulesRefusal({ smokingPolicy: "none", overnightGuests: "allowed" })).toBeNull();

    const { db, current } = fakeDb();
    await saveAddon(db, property, 3, { terms: { ...TERMS, residencyRules: { petsAllowed: false, maxOccupants: 2 } }, roomCode: "Studio", maxLeases: 1, turnoverDays: 2, monthlyPriority: false });
    await expect(submitAddon(db, property, 3)).rejects.toThrow(/living rules/);
    await saveAddon(db, property, 3, { terms: shown("Studio"), roomCode: "Studio", maxLeases: 1, turnoverDays: 2, monthlyPriority: false });
    await submitAddon(db, property, 3);
    expect(current().addonStatus).toBe("PENDING");
  });

  it("puts the add-on's own rules in the lease, never the nightly guests' house rules", () => {
    const row = termsToRow({ ...TERMS, residencyRules: { ...TERMS.residencyRules, quietHours: "22:00 to 06:00" } } as any);
    const services = { houseRules: { smokingPolicy: "allowed", overnightGuests: "allowed" } };
    const rules = livingRulesFor({ kind: "ADDON", residencyRules: row.residencyRules }, services);
    expect(rules).toEqual([
      "No smoking inside the home; smoking outside is allowed.",
      "Overnight visitors up to 5 nights a month in total, within the maximum number of occupants.",
      "Quiet hours: 22:00 to 06:00.",
    ]);
    expect(livingRulesFor({ kind: "HOME", residencyRules: row.residencyRules }, services)).toEqual(["Smoking is allowed.", "Overnight visitors are allowed, within the maximum number of occupants."]);
  });
});

describe("while NoLSAF reviews it", () => {
  const pending = () => ({ ...termsToRow(shown("Studio") as any), kind: "ADDON", addonStatus: "PENDING", roomCode: "Studio", maxLeases: 2, turnoverDays: 2, monthlyPriority: false });
  const input = { terms: shown("Studio"), roomCode: "Studio", maxLeases: 2, turnoverDays: 2, monthlyPriority: false };

  it("is locked: no edits to terms or settings", async () => {
    const { db } = fakeDb(pending());
    await expect(saveAddon(db, property, 3, { ...input, terms: { ...shown("Studio"), monthlyRent: 2_000_000 } })).rejects.toMatchObject({ status: 409 });
    await expect(updateAddonSettings(db, property, 3, { monthlyPriority: true })).rejects.toThrow(/Withdraw it from review/);
    expect(db.longStayListing.update).not.toHaveBeenCalled();
  });

  it("can be withdrawn back to a draft, then edited", async () => {
    const { db, current } = fakeDb(pending());
    await withdrawAddon(db, property, 3);
    expect(current().addonStatus).toBe("DRAFT");
    await saveAddon(db, property, 3, { ...input, terms: { ...shown("Studio"), monthlyRent: 2_000_000 } });
    expect(current()).toMatchObject({ addonStatus: "DRAFT", monthlyRent: 2_000_000 });
  });

  it("refuses to withdraw what is not in review, or someone else's", async () => {
    await expect(withdrawAddon(fakeDb({ ...pending(), addonStatus: "APPROVED" }).db, property, 3)).rejects.toMatchObject({ status: 409 });
    await expect(withdrawAddon(fakeDb(pending()).db, property, 4)).rejects.toMatchObject({ status: 404 });
  });

  it("says so when NoLSAF decided at the same moment", async () => {
    const { db } = fakeDb(pending());
    db.longStayListing.updateMany = vi.fn(async () => ({ count: 0 }));
    await expect(withdrawAddon(db, property, 3)).rejects.toThrow(/decided on it a moment ago/);
  });
});

describe("updateAddonSettings", () => {
  it("changes turnover and monthly priority with no review", async () => {
    const { db, current } = fakeDb({ kind: "ADDON", addonStatus: "APPROVED", turnoverDays: 2, monthlyPriority: false });
    await updateAddonSettings(db, property, 3, { turnoverDays: 9 as any, monthlyPriority: true });
    expect(current()).toMatchObject({ addonStatus: "APPROVED", turnoverDays: 7, monthlyPriority: true });
  });
});

describe("turnOffAddon", () => {
  it("is refused while a lease holds dates, and removes the add-on once none does", async () => {
    const held = fakeDb({ kind: "ADDON", addonStatus: "APPROVED" }, [{ id: 1 }]);
    await expect(turnOffAddon(held.db, property, 3)).rejects.toThrow(/every lease has ended/);
    expect(held.current()).not.toBeNull();

    const free = fakeDb({ kind: "ADDON", addonStatus: "APPROVED" });
    await turnOffAddon(free.db, property, 3);
    expect(free.current()).toBeNull();
  });
});

describe("reviewAddon", () => {
  it.each(["APPROVE", "RESUME"] as const)("requires current unit evidence for %s even with optional inspections", async action => {
    vi.stubEnv("LONG_STAY_REQUIRE_INSPECTION", "0");
    const row = { kind: "ADDON", addonStatus: action === "APPROVE" ? "PENDING" : "PAUSED", roomCode: "Studio", maxLeases: 1, currency: "TZS",
      residencyRules: { monthlyPhotos: [album("Studio")], monthlyAmenities: [{ roomCode: "Studio", items: ["Borehole"] }] } };
    const { db } = fakeDb(row);
    const checks = monthlyChecks({ ...property, longStayListing: row });
    const now = new Date("2027-01-01");
    const valid = { status: "PASSED", validUntil: new Date("2027-07-01"), checklist: { monthlyChecks: checks, [checks[0].key]: "PASS" } };
    for (const stale of [null, { ...valid, checklist: {} }, { ...valid, status: "SUBMITTED" },
      { ...valid, validUntil: new Date("2026-12-25") }, { ...valid, checklist: { ...valid.checklist, [checks[0].key]: "FAIL" } }]) {
      db.longStayInspection = { findFirst: async () => stale };
      await expect(reviewAddon(db, 9, action, null, now)).rejects.toThrow(/verify every new monthly amenity/);
    }
    expect(db.longStayListing.updateMany).not.toHaveBeenCalled();
    db.longStayInspection = { findFirst: async () => valid };
    expect((await reviewAddon(db, 9, action, null, now)).to).toBe("APPROVED");
  });

  it("approves a pending add-on, needs a reason to reject, and refuses while long stays are closed", async () => {
    const pending = fakeDb({ kind: "ADDON", addonStatus: "PENDING", roomCode: "Studio", maxLeases: 1, currency: "TZS", residencyRules: { monthlyPhotos: [album("Studio")] } });
    await expect(reviewAddon(pending.db, 9, "REJECT", null)).rejects.toThrow(/reason/);
    expect(await reviewAddon(pending.db, 9, "APPROVE", null)).toEqual({ from: "PENDING", to: "APPROVED" });

    vi.stubEnv("LONG_STAY_OPEN", "");
    const closed = fakeDb({ kind: "ADDON", addonStatus: "PENDING", roomCode: "Studio", maxLeases: 1, currency: "TZS" });
    await expect(reviewAddon(closed.db, 9, "APPROVE", null)).rejects.toThrow(/not open/);
  });
});

describe("saving the nightly listing keeps its add-on", () => {
  const base = { propertyId: 9, ownerId: 3, propertyType: "APARTMENT", terms: null, assisted: false };

  it("saves as nightly while add-on leases are open, and refuses monthly-only while the add-on exists", async () => {
    const { db } = fakeDb({ kind: "ADDON", addonStatus: "APPROVED" });
    db.tenancy.findMany = vi.fn(async () => [{ status: "ACTIVE" }]);
    await expect(validateRentalMode(db, { ...base, rentalMode: "NIGHTLY" })).resolves.toEqual({ rentalMode: "NIGHTLY", terms: null });
    await expect(validateRentalMode(db, { ...base, rentalMode: "LONG_STAY" })).rejects.toThrow(/Turn off monthly renting/);
  });

  it("still keeps a monthly-only home with an open tenancy from going nightly", async () => {
    const { db } = fakeDb({ kind: "HOME" });
    db.tenancy.findMany = vi.fn(async () => [{ status: "ACTIVE" }]);
    await expect(validateRentalMode(db, { ...base, rentalMode: "NIGHTLY" })).rejects.toThrow(/open tenancy/);
  });
});

describe("the home a tenant signs for", () => {
  const input = { roomCode: "Studio", maxLeases: 1, turnoverDays: 2, monthlyPriority: false };
  const only = (...photos: Array<{ url: string; area: string }>) => ({ ...TERMS, residencyRules: { ...TERMS.residencyRules, monthlyPhotos: [{ roomCode: "Studio", photos }] } });

  it("shows its bedroom, bathroom and kitchen before it goes to NoLSAF, and before it is approved", async () => {
    const { db, current } = fakeDb();
    await saveAddon(db, property, 3, { ...input, terms: only({ url: `${PHOTO}bed.jpg`, area: "BEDROOM" }) });
    await expect(submitAddon(db, property, 3)).rejects.toThrow(/Add kitchen, bathroom photos for Studio/);
    await saveAddon(db, property, 3, { ...input, terms: shown("Studio") });
    await submitAddon(db, property, 3);
    expect(current().addonStatus).toBe("PENDING");
    const bare = fakeDb({ kind: "ADDON", addonStatus: "PENDING", roomCode: "Studio", maxLeases: 1, currency: "TZS" });
    await expect(reviewAddon(bare.db, 9, "APPROVE", null)).rejects.toThrow(/Send it back/);
    const paused = fakeDb({ kind: "ADDON", addonStatus: "PAUSED", roomCode: "Studio", maxLeases: 1, currency: "TZS" });
    expect((await reviewAddon(paused.db, 9, "RESUME", null)).to).toBe("APPROVED");
  });

  it("takes photos of this listing or stored by NoLSAF, never another link", async () => {
    const own = "https://images.example.com/studio.jpg";
    const listing = { ...property, photos: [own], roomsSpec: ROOMS };
    await expect(saveAddon(fakeDb().db, listing, 3, { ...input, terms: only({ url: own, area: "BEDROOM" }) })).resolves.toBeTruthy();
    await expect(saveAddon(fakeDb().db, property, 3, { ...input, terms: only({ url: own, area: "BEDROOM" }) })).rejects.toThrow(/not uploaded here/);
    await expect(saveAddon(fakeDb().db, property, 3, { ...input, terms: shown("Penthouse") })).rejects.toThrow(/not let by the month/);
    await expect(saveAddon(fakeDb().db, property, 3, { ...input, terms: shown("Studio", "Studio") })).rejects.toThrow(/once per monthly home/);
  });

  it("does not review again when the database only returns the same photos in another key order", async () => {
    const row = { ...termsToRow(shown("Studio") as any), kind: "ADDON", addonStatus: "APPROVED", roomCode: "Studio", maxLeases: 1, turnoverDays: 2 } as any;
    row.residencyRules = Object.fromEntries(Object.entries(row.residencyRules).reverse());
    const { db, current } = fakeDb(row);
    await saveAddon(db, property, 3, { ...input, terms: shown("Studio"), turnoverDays: 5 });
    expect(current().addonStatus).toBe("APPROVED");
  });

  it("goes back to review when an approved home changes its photos", async () => {
    const { db, current } = fakeDb({ ...termsToRow(shown("Studio") as any), kind: "ADDON", addonStatus: "APPROVED", roomCode: "Studio", maxLeases: 1, turnoverDays: 2 });
    const more = shown("Studio");
    more.residencyRules.monthlyPhotos[0].photos.push({ url: `${PHOTO}view.jpg`, area: "BALCONY" });
    await saveAddon(db, property, 3, { ...input, terms: more });
    expect(current().addonStatus).toBe("PENDING");
  });

  it("keeps each room's photos apart from the shared ones", () => {
    const listing = { photos: ["https://a/front.jpg", "https://a/bed.jpg"], photoAreas: { "https://a/front.jpg": "OUTSIDE" }, roomsSpec: [{ code: "Studio", roomImages: ["https://a/bed.jpg"] }] };
    expect(listingPhotos(listing)).toEqual({ rooms: [{ code: "Studio", photos: [{ url: "https://a/bed.jpg", area: null }] }], shared: [{ url: "https://a/front.jpg", area: "OUTSIDE" }] });
  });

  it("is never unfurnished, because nightly guests stay there too", async () => {
    const bare = [{ code: "Studio", roomType: "Studio", rooms: 3, bookingMode: "ROOM" }];
    await expect(saveAddon(fakeDb().db, { ...property, roomsSpec: bare }, 3, { ...input, terms: { ...shown("Studio"), furnished: "UNFURNISHED" } })).rejects.toThrow(/cannot be unfurnished/);
    await expect(submitAddon(fakeDb({ ...termsToRow({ ...shown("Studio"), furnished: "UNFURNISHED" } as any), kind: "ADDON", addonStatus: "DRAFT", roomCode: "Studio", maxLeases: 1 }).db, { ...property, roomsSpec: bare }, 3)).rejects.toThrow(/cannot be unfurnished/);
  });
});
