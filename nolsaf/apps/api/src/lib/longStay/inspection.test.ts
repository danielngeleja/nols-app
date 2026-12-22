import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  acceptInspection, accrueInspectionFee, assignInspection, CHECKLIST, declineInspection, lapseInspectionInvitations, checkReport, endInspectionAfterDispute, evaluatePosition, inspectionCurrent,
  monthlyChecks, inspectionEvidence, inspectionRefusal, isInspectionRef, newInspectionRef, partnerConflict, prepareInspectionForApproval, publicInspectionReport, publicInspectionView, reportSchema, requestInspection, reviewInspection, submitInspection,
} from "./inspection.js";
import { checkVisitSlot, createEnquiry } from "./enquiry.js";

const NOW = new Date("2026-11-21T08:00:00Z");
const TODAY = "2026-11-21";
const allPass = Object.fromEntries(CHECKLIST.map((c) => [c.key, "PASS"])) as Record<string, "PASS" | "FAIL" | "NA">;
const report = { latitude: -6.7924, longitude: 39.2083, accuracyMeters: 12, capturedAt: "2026-11-21T07:30:00Z", checklist: allPass, findings: {}, recommendation: "PASS" as const, note: "Home matches the listing, all rooms seen." };
const photos = [1, 2, 3].map((n) => ({ publicId: `sales-visits/7/p${n}`, hash: `h${n}`, bytes: 1000 }));

function fakeDb(over: Record<string, any> = {}) {
  return {
    $queryRaw: vi.fn(async () => [{ id: 9 }]),
    $transaction: vi.fn(function (this: any, work: (tx: any) => Promise<unknown>) {
      return work(this);
    }),
    property: { findUnique: vi.fn(async () => ({ ownerId: 3, latitude: -6.7925, longitude: 39.2084 })), findFirst: vi.fn() },
    propertySalesAttribution: { findFirst: vi.fn(async () => null) },
    longStayInspection: {
      findFirst: vi.fn(async () => null),
      findMany: vi.fn(async () => []),
      create: vi.fn(async ({ data }: any) => ({ id: 1, ...data })),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    systemSetting: { findUnique: vi.fn(async () => ({ longStayInspectionFee: 25000 })) },
    salesPartnerContract: { findMany: vi.fn(async () => [{ id: 4, status: "ACTIVE", startsAt: new Date("2026-01-01"), expiresAt: new Date("2027-12-31") }]) },
    salesCommission: { create: vi.fn() },
    longStayEnquiry: { count: vi.fn(async () => 0), create: vi.fn(async ({ data }: any) => ({ id: 1, ...data })) },
    ...over,
  } as any;
}

beforeEach(() => { process.env.LONG_STAY_OPEN = "1"; });
afterEach(() => {
  delete process.env.LONG_STAY_OPEN;
  vi.unstubAllEnvs();
});

describe("references and validity", () => {
  it("uses random li_ references", () => {
    expect(isInspectionRef(newInspectionRef())).toBe(true);
    expect(isInspectionRef("li_1")).toBe(false);
  });

  it("counts only a passed inspection that has not run out", async () => {
    expect(inspectionCurrent({ status: "PASSED", validUntil: new Date("2027-11-21T00:00:00Z") }, TODAY)).toBe(true);
    expect(inspectionCurrent({ status: "PASSED", validUntil: new Date("2026-11-20T00:00:00Z") }, TODAY)).toBe(false);
    expect(inspectionCurrent({ status: "FAILED", validUntil: null }, TODAY)).toBe(false);
    expect(await inspectionRefusal(fakeDb(), 9, TODAY)).toMatch(/must inspect/);
    const expired = fakeDb({ longStayInspection: { findFirst: vi.fn(async () => ({ status: "PASSED", validUntil: new Date("2026-01-01T00:00:00Z") })) } });
    expect(await inspectionRefusal(expired, 9, TODAY)).toMatch(/run out/);
    expect(publicInspectionView({ status: "PASSED", validUntil: new Date("2027-11-21T00:00:00Z"), reviewedAt: new Date("2026-11-21T10:00:00Z") }, TODAY)).toEqual({ inspectedOn: "2026-11-21", validUntil: "2027-11-21" });
  });

  it.each([undefined, "0"])("allows approval and keeps a visit requested with setting %s", async (value) => {
    vi.stubEnv("LONG_STAY_REQUIRE_INSPECTION", value);
    const db = fakeDb();
    expect(await prepareInspectionForApproval(db, 9, TODAY)).toEqual({
      refusal: null, opened: expect.objectContaining({ status: "REQUESTED" }),
    });
    expect(db.longStayInspection.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ propertyId: 9, status: "REQUESTED" }),
    });
    expect(await inspectionRefusal(db, 9, TODAY)).toMatch(/must inspect/);
  });

  it.each([undefined, "1"])("preserves an assigned visit when the approval setting is %s", async (value) => {
    vi.stubEnv("LONG_STAY_REQUIRE_INSPECTION", value);
    const db = fakeDb();
    db.longStayInspection.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ status: "ASSIGNED" });
    expect(await prepareInspectionForApproval(db, 9, TODAY)).toEqual({
      refusal: value === "1" ? expect.stringMatching(/must inspect/) : null,
      opened: null,
    });
    expect(db.longStayInspection.create).not.toHaveBeenCalled();
  });

  it("locks the home once and links the new visit without starting a nested transaction", async () => {
    const tx = fakeDb({ $transaction: vi.fn(() => { throw new Error("nested transaction"); }) });
    const root = { $transaction: vi.fn((work: (client: any) => Promise<unknown>) => work(tx)) };
    tx.longStayInspection.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 42, publicRef: "failed", status: "FAILED" });
    const result = await requestInspection(root, 9, "REINSPECTION", "failed");
    expect(root.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.$transaction).not.toHaveBeenCalled();
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.longStayInspection.findFirst.mock.invocationCallOrder[0]);
    expect(result).toMatchObject({ created: true, inspection: { propertyId: 9, reason: "REINSPECTION", status: "REQUESTED", followUpOfId: 42 } });
  });

  it("returns the existing follow-up on retry and rejects an outdated failed visit", async () => {
    const db = fakeDb();
    const open = { id: 43, status: "ASSIGNED", followUpOfId: 42 };
    const last = { id: 42, publicRef: "failed", status: "FAILED" };
    db.longStayInspection.findFirst.mockResolvedValueOnce(open).mockResolvedValueOnce(last)
      .mockResolvedValueOnce(open).mockResolvedValueOnce(last);
    await expect(requestInspection(db, 9, "REINSPECTION", "failed")).resolves.toEqual({ inspection: open, created: false });
    await expect(requestInspection(db, 9, "REINSPECTION", "older")).rejects.toMatchObject({ status: 409 });
    expect(db.longStayInspection.create).not.toHaveBeenCalled();
  });

  it("opens one request per home at a time", async () => {
    const db = fakeDb();
    expect((await requestInspection(db, 9, "FIRST")).created).toBe(true);
    db.longStayInspection.findFirst = vi.fn(async () => ({ id: 1, status: "ASSIGNED" }));
    expect((await requestInspection(db, 9, "YEARLY")).created).toBe(false);
  });
});

describe("public inspection report", () => {
  it("publishes the approved checklist and visit dates without private evidence", async () => {
    const db = fakeDb();
    const results: Record<string, string | null> = { ...allPass, ACCESS: "FAIL", FURNISHING: "NA", UTILITIES_AS_LISTED: null };
    db.longStayInspection.findFirst.mockResolvedValueOnce({
      status: "PASSED",
      capturedAt: new Date("2026-11-20T22:00:00Z"),
      reviewedAt: new Date("2026-11-21T09:00:00Z"),
      validUntil: new Date("2027-11-21T00:00:00Z"),
      checklist: { ...results, findings: { ACCESS: { note: "Private finding", photoIndex: 2 } } },
      note: "Private note",
      latitude: -6.79,
      photos,
    });
    const { report, inspected } = await publicInspectionReport(db, 9, TODAY);
    expect(inspected).toEqual({ inspectedOn: "2026-11-21", validUntil: "2027-11-21" });
    expect(report).toEqual({
      status: "PASSED",
      visitedOn: "2026-11-21",
      reviewedOn: "2026-11-21",
      validUntil: "2027-11-21",
      checks: CHECKLIST.map((check) => ({ ...check, result: results[check.key] })),
    });
    expect(db.longStayInspection.findFirst).toHaveBeenCalledOnce();
  });

  it("shows the inspecting partner to the owner and leaves identity out of the public report", async () => {
    const db = fakeDb();
    db.longStayInspection.findFirst.mockResolvedValue({
      status: "PASSED",
      capturedAt: new Date("2026-11-21T08:00:00Z"),
      reviewedAt: new Date("2026-11-21T09:00:00Z"),
      validUntil: new Date("2027-11-21T00:00:00Z"),
      checklist: allPass,
      salesPartner: { agentCode: "SP-123", user: { name: "Inspector", email: "private@example.com" } },
    });
    expect((await publicInspectionReport(db, 9, TODAY, true)).report).toMatchObject({
      inspector: { name: "Inspector", code: "SP-123" },
    });
    expect(JSON.stringify((await publicInspectionReport(db, 9, TODAY, true)).report)).not.toContain("private@example.com");
    expect((await publicInspectionReport(db, 9, TODAY)).report).not.toHaveProperty("inspector");
  });

  it.each([
    ["REQUESTED", "PENDING"],
    ["SUBMITTED", "IN_REVIEW"],
    ["FAILED", "FOLLOW_UP"],
    ["PASSED", "EXPIRED"],
  ])("publishes only status when the latest inspection is %s without a current pass", async (status, expected) => {
    const db = fakeDb();
    db.longStayInspection.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ status, checklist: allPass });
    expect(await publicInspectionReport(db, 9, TODAY)).toEqual({
      inspected: null,
      report: { status: expected, visitedOn: null, reviewedOn: null, validUntil: null, checks: [] },
    });
  });
});

describe("assigning a partner", () => {
  it("refuses the owner and the partner who brought the home in", async () => {
    expect(await partnerConflict(fakeDb(), { id: 7, userId: 3 }, 9)).toMatch(/own home/);
    expect(await partnerConflict(fakeDb({ propertySalesAttribution: { findFirst: vi.fn(async () => ({ id: 1 })) } }), { id: 7, userId: 50 }, 9)).toMatch(/brought the home/);
    expect(await partnerConflict(fakeDb(), { id: 7, userId: 50 }, 9)).toBeNull();
  });

  it("invites the partner with 24 hours to reply, and only while waiting", async () => {
    const db = fakeDb();
    await assignInspection(db, { id: 1, propertyId: 9, status: "REQUESTED" }, { id: 7, userId: 50 }, 1, NOW);
    expect(db.longStayInspection.updateMany.mock.calls[0][0].data).toMatchObject({ status: "INVITED", salesPartnerId: 7, dueBy: new Date("2026-11-22T08:00:00Z") });
    await expect(assignInspection(db, { id: 1, propertyId: 9, status: "SUBMITTED" }, { id: 7, userId: 50 }, 1, NOW)).rejects.toMatchObject({ status: 409 });
  });

  it("lets NoLSAF invite someone else while an invitation is unanswered", async () => {
    const db = fakeDb();
    await assignInspection(db, { id: 1, propertyId: 9, status: "INVITED", salesPartnerId: 8 }, { id: 7, userId: 50 }, 1, NOW);
    expect(db.longStayInspection.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 1, status: "INVITED" }, data: { status: "INVITED", salesPartnerId: 7 } });
  });
});

describe("the partner's answer", () => {
  const invited = { id: 1, propertyId: 9, status: "INVITED", salesPartnerId: 7, dueBy: new Date("2026-11-22T08:00:00Z") };

  it("accepting starts the 5 days to visit", async () => {
    const db = fakeDb();
    const { dueBy } = await acceptInspection(db, invited, { id: 7, userId: 50 }, NOW);
    expect(dueBy).toEqual(new Date("2026-11-26T08:00:00Z"));
    expect(db.longStayInspection.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 1, status: "INVITED", salesPartnerId: 7 }, data: { status: "ASSIGNED", dueBy } });
  });

  it("only the invited partner can answer, and not after the deadline", async () => {
    await expect(acceptInspection(fakeDb(), invited, { id: 8, userId: 51 }, NOW)).rejects.toMatchObject({ status: 409 });
    await expect(acceptInspection(fakeDb(), invited, { id: 7, userId: 50 }, new Date("2026-11-22T09:00:00Z"))).rejects.toThrow(/expired/);
    await expect(declineInspection(fakeDb(), { ...invited, status: "ASSIGNED" }, 7)).rejects.toMatchObject({ status: 409 });
  });

  it("declining returns the home to NoLSAF with no partner", async () => {
    const db = fakeDb();
    await declineInspection(db, invited, 7);
    expect(db.longStayInspection.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 1, status: "INVITED", salesPartnerId: 7 }, data: { status: "REQUESTED", salesPartnerId: null, dueBy: null } });
  });

  it("lapses invitations nobody answered in 24 hours", async () => {
    const db = fakeDb();
    db.longStayInspection.findMany = vi.fn(async () => [{ id: 1, propertyId: 9, salesPartnerId: 7, publicRef: "li_x" }]);
    const lapsed = await lapseInspectionInvitations(db, NOW);
    expect(lapsed).toHaveLength(1);
    expect(db.longStayInspection.findMany.mock.calls[0][0].where).toEqual({ status: "INVITED", dueBy: { lt: NOW } });
    expect(db.longStayInspection.updateMany.mock.calls[0][0].data).toMatchObject({ status: "REQUESTED", salesPartnerId: null });
  });
});

describe("the partner's report", () => {
  it("needs every checklist item, and cannot pass with a required item missed", () => {
    expect(() => checkReport({ ...report, checklist: { WATER: "PASS" } }, NOW)).toThrow(/every item/);
    expect(() => checkReport({ ...report, checklist: { ...allPass, WATER: "FAIL" } }, NOW)).toThrow(/required item/);
    expect(() => checkReport({ ...report, checklist: { ...allPass, WATER: "NA" }, recommendation: "FAIL" }, NOW)).toThrow(/Yes or No/);
    expect(checkReport({ ...report, checklist: { ...allPass, WATER: "FAIL" }, findings: { WATER: { note: "No running water" } }, recommendation: "FAIL" }, NOW).failedRequired).toEqual(["WATER"]);
    expect(checkReport({ ...report, checklist: { ...allPass, ACCESS: "FAIL" }, findings: { ACCESS: { note: "Road is washed out", photoIndex: 2 } } }, NOW).failedRequired).toEqual([]);
    expect(() => checkReport({ ...report, capturedAt: "2026-11-18T07:00:00Z" }, NOW)).toThrow(/48 hours/);
    expect(() => checkReport({ ...report, capturedAt: "2026-11-21T09:00:00Z" }, NOW)).toThrow(/future/);
  });

  it("requires findings only for No answers and validates the optional photo link", () => {
    expect(() => checkReport({ ...report, checklist: { ...allPass, ACCESS: "FAIL" } }, NOW)).toThrow(/every item answered No/);
    expect(() => checkReport({ ...report, findings: { ACCESS: { note: "Road is washed out" } } }, NOW)).toThrow(/only be recorded/);
    expect(reportSchema.safeParse({ ...report, findings: { ACCESS: { note: "Road is washed out", photoIndex: 3 } } }).success).toBe(false);
    expect(reportSchema.safeParse({ ...report, findings: { ACCESS: { note: "<b></b>" } } }).success).toBe(false);
  });

  it("keeps legacy checklists and photo counts readable in admin review", () => {
    expect(inspectionEvidence(allPass, [...photos, {}])).toEqual({ checklist: allPass, findings: {}, photoLabels: [], photoCount: 4 });
  });

  it("works out the distance from the pin and the warning signs on the server", () => {
    expect(evaluatePosition(report, { latitude: -6.7925, longitude: 39.2084 }, NOW)).toEqual({ distanceMeters: 16, flags: [] });
    expect(evaluatePosition(report, { latitude: -6.8, longitude: 39.2083 }, NOW).flags).toContain("FAR_FROM_PIN");
    expect(evaluatePosition({ ...report, accuracyMeters: 400 }, null, NOW).flags).toEqual(["NO_PIN", "LOW_ACCURACY"]);
  });

  it("is sent only by the assigned partner, with exactly three different photos, and flags reused ones", async () => {
    const db = fakeDb();
    const assigned = { id: 1, propertyId: 9, status: "ASSIGNED", salesPartnerId: 7 };
    await expect(submitInspection(db, { ...assigned, salesPartnerId: 8 }, 7, report, photos, NOW)).rejects.toMatchObject({ status: 404 });
    await expect(submitInspection(db, assigned, 7, report, photos.slice(0, 2), NOW)).rejects.toThrow(/exactly 3/);
    await expect(submitInspection(db, assigned, 7, report, [...photos, { ...photos[0] }], NOW)).rejects.toThrow(/exactly 3/);
    await expect(submitInspection(db, assigned, 7, report, [...photos.slice(0, 2), { ...photos[0] }], NOW)).rejects.toThrow(/different/);
    db.longStayInspection.findMany = vi.fn(async () => [{ photos: [{ hash: "h2" }] }]);
    const out = await submitInspection(db, assigned, 7, report, photos, NOW);
    expect(out.flags).toContain("DUPLICATE_PHOTO");
    expect(db.longStayInspection.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 1, status: "ASSIGNED", salesPartnerId: 7 }, data: { status: "SUBMITTED", distanceMeters: 16 } });
  });
});

describe("monthly amenity evidence", () => {
  const property = {
    latitude: report.latitude, longitude: report.longitude, services: { ac: true },
    roomsSpec: [{ code: "A", roomType: "Suite", otherAmenities: ["CCTV"] }, { code: "B", roomType: "Suite" }],
    longStayListing: { kind: "ADDON", residencyRules: { monthlyAmenities: [
      { roomCode: "A", items: ["CCTV", "Air conditioning", "Water tank"] },
      { roomCode: "B", items: ["CCTV", "Water tank"] },
    ] } },
  };
  const extra = monthlyChecks(property);
  const assigned = { id: 1, propertyId: 9, status: "ASSIGNED", salesPartnerId: 7 };
  const answers: typeof allPass = Object.fromEntries(extra.map(c => [c.key, "PASS" as const]));
  const dbForHome = () => fakeDb({ property: { findUnique: vi.fn(async () => property) } });
  it("excludes inherited unit and property features while keeping the same item distinct across units", () => {
    expect(extra.map(c => c.label)).toEqual(["Suite (A) · Water tank", "Suite (B) · CCTV", "Suite (B) · Water tank"]);
    expect(new Set(extra.map(c => c.key)).size).toBe(3);
    expect(monthlyChecks({ ...property, services: { tags: ["Security cameras"], ac: true } })).toHaveLength(2);
    const whole = { roomsSpec: [property.roomsSpec[0]], longStayListing: { kind: "ADDON",
      residencyRules: { monthlyAmenities: [{ roomCode: null, items: ["CCTV", "Stove"] }] } } };
    expect(monthlyChecks(whole).map(c => c.label)).toEqual(["Whole home · Stove"]);
  });
  it("requires every answer and disallows NA, fabricated items and unjustified failures", async () => {
    const db = dbForHome();
    await expect(submitInspection(db, assigned, 7, report, photos, NOW)).rejects.toThrow(/every item/);
    const overrides: Array<typeof allPass> = [{ [extra[0].key]: "NA" }, { [extra[0].key]: "FAIL" }, { MONTHLY_fake: "PASS" }];
    for (const override of overrides) {
      await expect(submitInspection(db, assigned, 7, { ...report, checklist: { ...allPass, ...answers, ...override } }, photos, NOW)).rejects.toThrow();
    }
    const key = extra[1].key;
    const failed = { ...report, recommendation: "FAIL" as const, checklist: { ...allPass, ...answers, [key]: "FAIL" as const } };
    await expect(submitInspection(db, assigned, 7, failed, photos, NOW)).rejects.toThrow(/finding/);
    await submitInspection(db, assigned, 7, { ...failed, findings: { [key]: { note: "No camera installed" } } }, photos, NOW);
    const saved = db.longStayInspection.updateMany.mock.calls[0][0].data.checklist;
    expect(inspectionEvidence(saved, photos)).toMatchObject({ monthlyChecks: extra, checklist: { [key]: "FAIL" }, findings: { [key]: { note: "No camera installed" } } });
  });
  it("saves server labels and refuses stale reports before accepting a PASS", async () => {
    const db = dbForHome();
    await submitInspection(db, assigned, 7, { ...report, checklist: { ...allPass, ...answers } }, photos, NOW);
    const submitted = { ...assigned, ...db.longStayInspection.updateMany.mock.calls[0][0].data };
    await expect(reviewInspection(db, { ...submitted, checklist: allPass }, 1, "PASS", "Reviewed", TODAY, NOW)).rejects.toThrow(/verification/);
    expect((await reviewInspection(db, submitted, 1, "PASS", "Reviewed", TODAY, NOW)).status).toBe("PASSED");
  });
});

describe("NoLSAF's decision", () => {
  const submitted = { id: 1, propertyId: 9, status: "SUBMITTED", salesPartnerId: 7, recommendation: "PASS", flags: [] };

  it("passes for a year and pays the partner the flat fee once", async () => {
    const db = fakeDb();
    const result = await reviewInspection(db, submitted, 1, "PASS", "Report checked", TODAY, NOW);
    expect(result).toMatchObject({ status: "PASSED", feeAmount: 25000 });
    expect(db.longStayInspection.updateMany.mock.calls[0][0].data).toMatchObject({ status: "PASSED", validUntil: new Date("2027-11-21T00:00:00Z"), feeAmount: 25000 });
    expect(db.salesCommission.create.mock.calls[0][0].data).toMatchObject({ type: "LONG_STAY_INSPECTION", sourceKey: "LONG_STAY_INSPECTION:1", commissionAmount: 25000, status: "ELIGIBLE", contractId: 4 });
  });

  it("pays for a fail too, but not for a redo, so passing a bad home earns nothing extra", async () => {
    const fail = fakeDb();
    expect((await reviewInspection(fail, { ...submitted, recommendation: "FAIL" }, 1, "FAIL", "Water not working", TODAY, NOW)).status).toBe("FAILED");
    expect(fail.salesCommission.create).toHaveBeenCalled();
    const redo = fakeDb();
    expect((await reviewInspection(redo, submitted, 1, "REDO", "Photos too dark", TODAY, NOW)).status).toBe("ASSIGNED");
    expect(redo.salesCommission.create).not.toHaveBeenCalled();
  });

  it("will not pass a report far from the pin, with reused photos, or recommended FAIL", async () => {
    await expect(reviewInspection(fakeDb(), { ...submitted, flags: ["FAR_FROM_PIN"] }, 1, "PASS", "ok then", TODAY, NOW)).rejects.toThrow(/FAR_FROM_PIN/);
    await expect(reviewInspection(fakeDb(), { ...submitted, flags: ["DUPLICATE_PHOTO"] }, 1, "PASS", "ok then", TODAY, NOW)).rejects.toThrow(/DUPLICATE_PHOTO/);
    await expect(reviewInspection(fakeDb(), { ...submitted, recommendation: "FAIL" }, 1, "PASS", "ok then", TODAY, NOW)).rejects.toThrow(/recommended FAIL/);
    await expect(reviewInspection(fakeDb(), { ...submitted, status: "PASSED" }, 1, "PASS", "ok then", TODAY, NOW)).rejects.toMatchObject({ status: 409 });
  });

  it("pays nothing without an earning contract, and never twice", async () => {
    const none = fakeDb({ salesPartnerContract: { findMany: vi.fn(async () => []) } });
    expect(await accrueInspectionFee(none, submitted, 25000, NOW)).toEqual({ created: false, reason: "NO_EARNING_CONTRACT" });
    const twice = fakeDb({ salesCommission: { create: vi.fn(async () => { throw Object.assign(new Error("dup"), { code: "P2002" }); }) } });
    expect(await accrueInspectionFee(twice, submitted, 25000, NOW)).toEqual({ created: false, reason: "ALREADY_ACCRUED" });
  });

  it("an upheld dispute ends the inspection at once and opens a new one", async () => {
    const db = fakeDb();
    await endInspectionAfterDispute(db, 9, TODAY);
    expect(db.longStayInspection.updateMany.mock.calls[0][0].data).toEqual({ validUntil: new Date("2026-11-20T00:00:00Z") });
    expect(db.longStayInspection.create.mock.calls[0][0].data).toMatchObject({ reason: "AFTER_DISPUTE", status: "REQUESTED" });
  });
});

describe("Ask NoLSAF", () => {
  const home = { id: 9, ownerId: 3, type: "APARTMENT", title: "Sea View Flats" };
  const input = { userId: 20, propertyKey: "abcdefghijklmnopqrstu", kind: "QUESTION" as const, text: "Is parking included? Call me 0712 345 678" };

  it("goes to NoLSAF with contacts hidden", async () => {
    const db = fakeDb({ property: { findFirst: vi.fn(async () => home) } });
    const { enquiry } = await createEnquiry(db, input, NOW);
    expect(enquiry.publicRef).toMatch(/^le_/);
    expect(enquiry.text).not.toContain("0712");
  });

  it("needs visit times for a visit, and refuses the owner and too many open questions", async () => {
    const db = fakeDb({ property: { findFirst: vi.fn(async () => home) } });
    await expect(createEnquiry(db, { ...input, kind: "VISIT" }, NOW)).rejects.toThrow(/times/);
    expect(() => checkVisitSlot("2026-11-21T09:00:00Z", NOW)).toThrow(/4 hours/);
    await expect(createEnquiry(db, { ...input, userId: 3 }, NOW)).rejects.toMatchObject({ status: 403 });
    db.longStayEnquiry.count = vi.fn(async () => 5);
    await expect(createEnquiry(db, input, NOW)).rejects.toMatchObject({ status: 429 });
  });
});
