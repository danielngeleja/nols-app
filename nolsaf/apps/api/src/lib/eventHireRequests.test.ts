import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./salesAgency.js", () => ({ agencyGateFailure: (g: any) => g.failure, loadAgencyGateInput: vi.fn(async () => ({ failure: null })) }));
vi.mock("./notifications.js", () => ({ publishUserNotification: vi.fn() }));
import { loadAgencyGateInput } from "./salesAgency.js";
import { publishUserNotification } from "./notifications.js";
import { addEventOperatingMinutes, blockBody, createEventBlock, createEventRequest, decideEventRequest, effectiveEventStatus, eventActorScope, eventRequestView, partnerSafetyStep, quoteEventRequest, requestBody, runEventRequestLifecycle, runPartnerSafetyNet } from "./eventHireRequests.js";

const now = new Date("2026-11-27T07:00:00Z"); // 10:00 EAT
const version = "a".repeat(64);
const ref = `er_${"a".repeat(32)}`;
const input = { propertyId: 7, startsAt: "2026-12-02T10:00:00+03:00", endsAt: "2026-12-02T14:00:00+03:00", eventType: "MEETING" as const, people: 50, seating: "SEATED" as const, package: "HALF_DAY" as const, assisted: true };
const terms = { spaceType: "HALL", eventTypes: ["MEETING"], capacitySeated: 60, capacityStanding: 100, earliestStart: "08:00", latestEnd: "23:00", halfDayPrice: 100000, fullDayPrice: 200000, eveningPrice: 150000, depositMode: "PERCENT", depositPercent: 25, cleaningFee: 10000 };
const property = () => ({ id: 7, ownerId: 20, title: "Hotel hall", status: "APPROVED", rentalMode: "NIGHTLY", eventHire: { status: "APPROVED", terms, termsFingerprint: version, approvedFingerprint: version } });
const record = (overrides: any = {}) => ({ id: 1, reference: ref, propertyId: 7, clientUserId: 10, assisted: true, status: "WAITING_OWNER", version: 1, startsAt: new Date(input.startsAt), endsAt: new Date(input.endsAt), expiresAt: new Date("2026-11-28T07:00:00Z"), termsFingerprint: version, holdExpiresAt: null, salesPartnerId: 30, quote: { total: 141000 }, reminderAt: now, escalateAt: now, ...overrides });
function database(row = record()) {
  const db: any = {
    $queryRaw: vi.fn(async () => []),
    user: { findUnique: vi.fn(async () => ({ phoneVerifiedAt: now })), findMany: vi.fn(async () => [{ id: 40 }]) },
    property: { findUnique: vi.fn(async () => property()), findFirst: vi.fn(async () => property()) },
    salesPartnerProfile: { findUnique: vi.fn(async () => ({ userId: 31 })) },
    eventHireRequest: { count: vi.fn(async () => 0), findFirst: vi.fn(async (args: any) => args.where.reference ? row : null),
      findUnique: vi.fn(async () => row), findMany: vi.fn(async () => []),
      create: vi.fn(async ({ data }: any) => ({ id: 2, version: 1, status: "WAITING_OWNER", ...data })),
      update: vi.fn(async ({ data }: any) => ({ ...row, ...data, version: row.version + 1 })) },
    eventHireBlock: { findFirst: vi.fn(async () => null), create: vi.fn(async ({ data }: any) => data) },
    eventHireBooking: { findFirst: vi.fn(async () => null) },
    eventHireRequestEvent: { findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})) }, notification: { create: vi.fn(async ({ data }: any) => ({ id: 1, createdAt: now, ...data })) },
  };
  db.$transaction = vi.fn(async (fn: any) => fn(db));
  return db;
}
beforeEach(() => {
  vi.mocked(loadAgencyGateInput).mockResolvedValue({ failure: null } as any);
  vi.mocked(publishUserNotification).mockClear();
});

describe("event request validation and pricing", () => {
  it("rejects extra identities, prices and arbitrary fields", () => {
    expect(requestBody.safeParse({ ...input, clientUserId: 99 }).success).toBe(false);
    expect(requestBody.safeParse({ ...input, total: 1 }).success).toBe(false);
    expect(blockBody.safeParse({ startsAt: input.startsAt, endsAt: input.endsAt, reason: "UNAVAILABLE", propertyId: 8 }).success).toBe(false);
  });
  it("calculates the approved rate, split fees, deposit and cleaning on the server", () => {
    expect(quoteEventRequest({ terms }, input, now)).toMatchObject({ ownerPrice: 100000, ownerReceives: 90000, clientFee: 6000, deposit: 25000, cleaningFee: 10000, total: 141000 });
  });
  it.each([
    { people: 61 }, { eventType: "WEDDING" }, { endsAt: "2026-12-02T16:00:00+03:00" },
    { startsAt: "2026-12-02T07:00:00+03:00" }, { startsAt: "2026-12-02T22:00:00+03:00", endsAt: "2026-12-03T01:00:00+03:00" },
    { startsAt: "2026-12-02T10:00:01+03:00" }, { startsAt: "2026-11-01T10:00:00+03:00" },
  ])("rejects invalid capacity, type, hours and package %#", (change) => {
    expect(() => quoteEventRequest({ terms }, { ...input, ...change } as any, now)).toThrow();
  });
  it("supports an event window crossing midnight", () => {
    expect(quoteEventRequest({ terms: { ...terms, earliestStart: "18:00", latestEnd: "02:00" } }, { ...input, startsAt: "2026-12-02T23:00:00+03:00", endsAt: "2026-12-03T01:00:00+03:00" }, now).total).toBe(141000);
  });
  it("fails closed for whole-house accommodation inventory", () => {
    expect(() => quoteEventRequest({ terms: { ...terms, spaceType: "WHOLE_HOUSE" } }, input, now)).toThrow(/assistance/);
  });
  it("counts operating minutes across the evening", () => {
    expect(addEventOperatingMinutes(new Date("2026-11-27T14:45:00Z"), 30).toISOString()).toBe("2026-11-28T06:15:00.000Z");
  });
  it("expires a hold without relying on the worker", () => {
    expect(effectiveEventStatus(record({ status: "READY_TO_PAY", holdExpiresAt: now }), now)).toBe("EXPIRED");
    expect(eventRequestView(record({ status: "READY_TO_PAY" }), now).canPay).toBe(false);
  });
});

describe("private creation and atomic availability", () => {
  it("locks account and venue, writes notification and history, and leaves the parent untouched", async () => {
    const db = database();
    const row = await createEventRequest(db, { kind: "CLIENT", userId: 10 }, input, now);
    expect(row.reference).toMatch(/^er_[A-Za-z0-9_-]{32}$/);
    expect(db.$queryRaw.mock.calls.map((call: any) => call.slice(1))).toEqual([[10], [7]]);
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "ReadCommitted" }));
    expect(db.eventHireRequestEvent.create).toHaveBeenCalled();
    const ownerNotice = expect.objectContaining({ ownerId: 20, userId: 20, unread: true,
      meta: { notificationKind: "event_hire_request", reference: row.reference,
        href: `/owner/properties/events?tab=requests&ref=${row.reference}` } });
    expect(db.notification.create).toHaveBeenCalledWith({ data: ownerNotice });
    expect(publishUserNotification).toHaveBeenCalledWith(ownerNotice, "event_hire_request");
    expect(db.property.update).toBeUndefined();
  });
  it("does not publish an owner notice if the transaction fails to commit", async () => {
    const db = database();
    db.$transaction.mockImplementation(async (fn: any) => { await fn(db); throw new Error("commit failed"); });
    await expect(createEventRequest(db, { kind: "CLIENT", userId: 10 }, input, now)).rejects.toThrow("commit failed");
    expect(publishUserNotification).not.toHaveBeenCalled();
  });
  it("allows a signed-in client to request a venue without a verified phone", async () => {
    const db = database(); db.user.findUnique.mockResolvedValue({ phoneVerifiedAt: null });
    await expect(createEventRequest(db, { kind: "CLIENT", userId: 10 }, input, now)).resolves.toMatchObject({
      clientUserId: 10, status: "WAITING_OWNER",
    });
  });
  it("caps open requests even across authenticated submissions", async () => {
    const db = database(); db.eventHireRequest.count.mockResolvedValue(5);
    await expect(createEventRequest(db, { kind: "CLIENT", userId: 10 }, input, now)).rejects.toMatchObject({ status: 429 });
  });
  it.each(["parent", "offering", "fingerprint"])("rejects unavailable %s", async (condition) => {
    const db = database(); const p = property();
    if (condition === "parent") p.status = "SUSPENDED";
    if (condition === "offering") p.eventHire.status = "PAUSED";
    if (condition === "fingerprint") p.eventHire.approvedFingerprint = "b".repeat(64);
    db.property.findUnique.mockResolvedValue(p);
    await expect(createEventRequest(db, { kind: "CLIENT", userId: 10 }, input, now)).rejects.toMatchObject({ status: 404 });
  });
  it("rejects a conflicting hold using strict half-open interval predicates", async () => {
    const db = database(); db.eventHireRequest.findFirst.mockResolvedValue({ id: 88 });
    await expect(createEventRequest(db, { kind: "CLIENT", userId: 10 }, input, now)).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(db.eventHireRequest.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ startsAt: { lt: new Date(input.endsAt) }, endsAt: { gt: new Date(input.startsAt) } }) }));
  });
  it("prevents an owner block overwriting a confirmed hold", async () => {
    const db = database(); db.eventHireRequest.findFirst.mockResolvedValue({ id: 88 });
    await expect(createEventBlock(db, { kind: "OWNER", userId: 20 }, 7, { startsAt: input.startsAt, endsAt: input.endsAt, reason: "EXTERNAL_BOOKING" }, now)).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });
});

describe("decisions and authorisation", () => {
  it("writes a venue assignment to the selected partner's Sales inbox and publishes it after commit", async () => {
    const db = database(record({ salesPartnerId: null }));
    db.$transaction.mockImplementationOnce(async (operation: any) => {
      const result = await operation(db);
      expect(publishUserNotification).not.toHaveBeenCalled();
      return result;
    });
    await decideEventRequest(db, { kind: "ADMIN", userId: 40 }, ref, { action: "ASSIGN", version: 1, partnerId: 30 }, now);
    const notice = {
      userId: 31, type: "sales", title: "New venue assignment",
      body: "Review and accept the request for Hotel hall to start coordinating availability.",
      meta: { notificationKind: "event_hire_request", reference: ref, action: "ASSIGN",
        href: `/sales/event-requests?tab=requests&ref=${ref}`, actionPath: `/sales/event-requests?tab=requests&ref=${ref}` },
    };
    expect(db.notification.create).toHaveBeenCalledWith({ data: notice });
    expect(publishUserNotification).toHaveBeenCalledWith(expect.objectContaining(notice), "event_hire_request");
  });

  it("lets only the assigned partner accept and treats repeat acceptance as idempotent", async () => {
    const db = database();
    const partner = { kind: "PARTNER" as const, userId: 31, partnerId: 30 };
    const action = { action: "ACCEPT", version: 1 };
    await expect(decideEventRequest(db, { kind: "OWNER", userId: 20 }, ref, action, now)).rejects.toMatchObject({ status: 403 });
    await expect(decideEventRequest(db, partner, ref, action, now)).resolves.toMatchObject({ status: "WAITING_OWNER" });
    expect(db.eventHireRequestEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "ACCEPT", actorUserId: 31 }) });
    db.eventHireRequestEvent.findFirst.mockResolvedValue({ action: "ACCEPT", actorUserId: 31 });
    await decideEventRequest(db, partner, ref, action, now);
    expect(db.eventHireRequestEvent.create).toHaveBeenCalledTimes(1);
  });
  it("requires the owner's acceptance of NoLSAF terms and records it with the confirmation", async () => {
    const db = database();
    const owner = { kind: "OWNER" as const, userId: 20 };
    const action = { action: "CONFIRM", version: 1 };
    for (const input of [action, { ...action, termsAccepted: false }]) {
      await expect(decideEventRequest(db, owner, ref, input, now)).rejects.toMatchObject({ code: "TERMS_ACCEPTANCE_REQUIRED", status: 400 });
    }
    expect(db.eventHireRequest.update).not.toHaveBeenCalled();
    await expect(decideEventRequest(db, owner, ref, { ...action, termsAccepted: true }, now)).resolves.toMatchObject({ status: "OWNER_CONFIRMED" });
    expect(db.eventHireRequestEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: "CONFIRM", details: { from: "WAITING_OWNER", to: "OWNER_CONFIRMED", termsAccepted: true },
    }) });
  });
  it("requires a written owner decline reason and records it in the request activity", async () => {
    const db = database();
    const owner = { kind: "OWNER" as const, userId: 20 };
    const decline = { action: "DECLINE", version: 1 };
    for (const payload of [decline, { ...decline, reason: "   " }]) {
      await expect(decideEventRequest(db, owner, ref, payload, now)).rejects.toMatchObject({ code: "DECLINE_REASON_REQUIRED", status: 400 });
    }
    expect(db.eventHireRequest.update).not.toHaveBeenCalled();
    await expect(decideEventRequest(db, owner, ref, { ...decline, reason: "  Already booked  " }, now)).resolves.toMatchObject({ status: "DECLINED" });
    expect(db.eventHireRequestEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: "DECLINE", details: { from: "WAITING_OWNER", to: "DECLINED", note: "Already booked" },
    }) });
  });
  it.each([
    [{ kind: "CLIENT", userId: 10 }, { clientUserId: 10 }],
    [{ kind: "OWNER", userId: 20 }, { property: { ownerId: 20 } }],
    [{ kind: "PARTNER", userId: 31, partnerId: 30 }, { salesPartnerId: 30 }],
  ])("scopes every actor %#", (actor, scope) => expect(eventActorScope(actor as any)).toEqual(scope));
  it("hides another owner's record", async () => {
    const db = database(); db.eventHireRequest.findFirst.mockResolvedValue(null);
    await expect(decideEventRequest(db, { kind: "OWNER", userId: 999 }, ref, { action: "CONFIRM", version: 1, termsAccepted: true }, now)).rejects.toMatchObject({ status: 404 });
  });
  it("checks version again after acquiring the venue lock", async () => {
    const db = database(); db.eventHireRequest.findFirst.mockResolvedValueOnce(record()).mockResolvedValueOnce(record({ version: 2 }));
    await expect(decideEventRequest(db, { kind: "OWNER", userId: 20 }, ref, { action: "CONFIRM", version: 1, termsAccepted: true }, now)).rejects.toMatchObject({ code: "CHANGED" });
    expect(db.eventHireRequest.update).not.toHaveBeenCalled();
  });
  it("does not allow expired confirmation or silent auto-approval", async () => {
    const db = database(record({ expiresAt: now }));
    await expect(decideEventRequest(db, { kind: "OWNER", userId: 20 }, ref, { action: "CONFIRM", version: 1, termsAccepted: true }, now)).rejects.toMatchObject({ code: "CLOSED" });
  });
  it("holds assisted requests for owner and partner checks", async () => {
    const db = database();
    const row = await decideEventRequest(db, { kind: "OWNER", userId: 20 }, ref, { action: "CONFIRM", version: 1, termsAccepted: true }, now);
    expect(row).toMatchObject({ status: "OWNER_CONFIRMED", confirmationVia: "APP", confirmedOwnerId: 20 });
    expect(row.holdExpiresAt.getTime() - now.getTime()).toBe(2 * 3600000);
  });
  it.each(["expiresAt", "startsAt"])("caps a phone-confirmed assisted hold at %s", async (limit) => {
    const cutoff = new Date(now.getTime() + 75 * 60_000);
    const db = database(record({ [limit]: cutoff }));
    const row = await decideEventRequest(db, { kind: "PARTNER", userId: 31, partnerId: 30 }, ref,
      { action: "RECORD_CALL", version: 1, attested: true, note: "The owner confirmed the requested slot." }, now);
    expect(row).toMatchObject({ status: "OWNER_CONFIRMED", confirmationVia: "PARTNER_CALL", holdExpiresAt: cutoff });
  });
  it("allows a direct request without forcing an Agency Desk partner", async () => {
    const db = database(record({ assisted: false, salesPartnerId: null }));
    const row = await decideEventRequest(db, { kind: "OWNER", userId: 20 }, ref, { action: "CONFIRM", version: 1, termsAccepted: true }, now);
    expect(row).toMatchObject({ status: "READY_TO_PAY", holdExpiresAt: new Date(now.getTime() + 3600000) });
  });
  it("a client cannot confirm owner availability", async () => {
    await expect(decideEventRequest(database(), { kind: "CLIENT", userId: 10 }, ref, { action: "CONFIRM", version: 1, termsAccepted: true }, now)).rejects.toMatchObject({ status: 403 });
  });
  it("rechecks revoked agency capability inside the transaction", async () => {
    vi.mocked(loadAgencyGateInput).mockResolvedValue({ failure: "SUSPENDED" } as any);
    const db = database();
    await expect(decideEventRequest(db, { kind: "PARTNER", userId: 31, partnerId: 30 }, ref, { action: "APPROVE", version: 1, attested: true }, now)).rejects.toMatchObject({ status: 404 });
    expect(db.eventHireRequest.update).not.toHaveBeenCalled();
  });
  it("a recorded call cannot be approved by the same partner without owner acknowledgement", async () => {
    const db = database(record({ status: "OWNER_CONFIRMED", confirmationVia: "PARTNER_CALL", holdExpiresAt: new Date(now.getTime() + 3600000) }));
    await expect(decideEventRequest(db, { kind: "PARTNER", userId: 31, partnerId: 30 }, ref, { action: "APPROVE", version: 1, attested: true }, now)).rejects.toMatchObject({ code: "OWNER_ACK_REQUIRED" });
  });
  it("owner acknowledgement preserves the original hold deadline", async () => {
    const hold = new Date(now.getTime() + 600000);
    const db = database(record({ status: "OWNER_CONFIRMED", confirmationVia: "PARTNER_CALL", holdExpiresAt: hold }));
    const row = await decideEventRequest(db, { kind: "OWNER", userId: 20 }, ref, { action: "CONFIRM", version: 1, termsAccepted: true }, now);
    expect(row.confirmationVia).toBe("APP"); expect(row.holdExpiresAt).toEqual(hold);
  });
  it("fails the transaction if its audit record cannot be written", async () => {
    const db = database(); db.eventHireRequestEvent.create.mockRejectedValue(new Error("disk unavailable"));
    await expect(decideEventRequest(db, { kind: "OWNER", userId: 20 }, ref, { action: "CONFIRM", version: 1, termsAccepted: true }, now)).rejects.toThrow("disk unavailable");
    expect(db.notification.create).not.toHaveBeenCalled();
  });
  it("does not expose actor identities or call notes in the request projection", () => {
    const view = eventRequestView(record({ clientUserId: 99, confirmedOwnerId: 20, ownerContact: "secret", events: [{ details: "secret" }] }), now);
    expect(view).not.toHaveProperty("clientUserId"); expect(view).not.toHaveProperty("confirmedOwnerId"); expect(view).not.toHaveProperty("events");
  });
  it("requires an independent reviewer for a partner's phone confirmation", async () => {
    const row = record({ status: "OWNER_CONFIRMED", confirmationVia: "PARTNER_CALL", confirmedOwnerId: 20, holdExpiresAt: new Date(now.getTime() + 3600000) });
    await expect(decideEventRequest(database(row), { kind: "ADMIN", userId: 31 }, ref, { action: "VERIFY_CALL", version: 1, attested: true, note: "I called the owner back." }, now)).rejects.toMatchObject({ code: "SELF_APPROVAL" });
    const result = await decideEventRequest(database(row), { kind: "ADMIN", userId: 40 }, ref, { action: "VERIFY_CALL", version: 1, attested: true, note: "I called the owner back." }, now);
    expect(result.confirmationVia).toBe("DESK_CALL"); expect(result.status).toBe("OWNER_CONFIRMED");
    expect(result.partnerApprovedAt).toBeUndefined();
  });
  it("partner approval preserves the shorter hold deadline", async () => {
    const expires = new Date(now.getTime() + 10 * 60000);
    const db = database(record({ status: "OWNER_CONFIRMED", confirmationVia: "APP", confirmedOwnerId: 20, holdExpiresAt: expires }));
    const result = await decideEventRequest(db, { kind: "PARTNER", userId: 31, partnerId: 30 }, ref, { action: "APPROVE", version: 1, attested: true }, now);
    expect(result.status).toBe("READY_TO_PAY"); expect(result.holdExpiresAt).toEqual(expires);
    expect(eventRequestView(result, now)).toMatchObject({ status: "READY_TO_PAY", partnerAssigned: true, partnerApprovedAt: now });
    expect(publishUserNotification).toHaveBeenCalledWith(expect.objectContaining({ userId: 10, meta: expect.objectContaining({
      actionPath: `/account/event-requests?tab=requests&ref=${ref}`,
    }) }), "event_hire_request");
  });
  it("escalates overdue owner requests without confirming them", async () => {
    const db = database(); db.eventHireRequest.findMany.mockResolvedValue([{ id: 1, propertyId: 7 }]);
    await runEventRequestLifecycle(db, now);
    expect(db.eventHireRequestEvent.create.mock.calls.map((c: any) => c[0].data.action)).toEqual(["OWNER_REMINDER", "ESCALATED"]);
    expect(db.eventHireRequest.update.mock.calls.every((c: any) => c[0].data.status === undefined)).toBe(true);
    expect(publishUserNotification).toHaveBeenCalledWith(expect.objectContaining({
      ownerId: 20, userId: 20, body: "Please confirm or decline the requested event time.",
    }), "event_hire_request");
  });
});

describe("partner safety net", () => {
  const late = new Date("2026-11-27T19:00:00Z"); // 22:00 EAT
  const at = (iso: string) => new Date(iso);
  const assign = (createdAt: Date) => ({ action: "ASSIGN", createdAt, details: {} });

  it("an assisted owner confirmation at night is still held the next morning", async () => {
    const db = database(record({ expiresAt: at("2026-11-28T19:00:00Z") }));
    const row = await decideEventRequest(db, { kind: "OWNER", userId: 20 }, ref, { action: "CONFIRM", version: 1, termsAccepted: true }, late);
    expect(row.holdExpiresAt.toISOString()).toBe("2026-11-28T08:00:00.000Z"); // 11:00 EAT, two working hours after opening
  });
  it("the hold never outlives the request itself", async () => {
    const expiresAt = at("2026-11-27T21:00:00Z");
    const db = database(record({ expiresAt }));
    const row = await decideEventRequest(db, { kind: "OWNER", userId: 20 }, ref, { action: "CONFIRM", version: 1, termsAccepted: true }, late);
    expect(row.holdExpiresAt).toEqual(expiresAt);
  });
  it("an independent admin can approve when the owner confirmed in the app", async () => {
    const hold = new Date(now.getTime() + 3600000);
    const row = record({ status: "OWNER_CONFIRMED", confirmationVia: "APP", confirmedOwnerId: 20, holdExpiresAt: hold });
    const result = await decideEventRequest(database(row), { kind: "ADMIN", userId: 40 }, ref, { action: "APPROVE", version: 1, attested: true }, now);
    expect(result).toMatchObject({ status: "READY_TO_PAY", partnerApprovedAt: now });
  });
  it("the desk cannot approve a partner's own phone record or approve as the partner", async () => {
    const hold = new Date(now.getTime() + 3600000);
    const called = record({ status: "OWNER_CONFIRMED", confirmationVia: "PARTNER_CALL", confirmedOwnerId: 20, holdExpiresAt: hold });
    await expect(decideEventRequest(database(called), { kind: "ADMIN", userId: 40 }, ref, { action: "APPROVE", version: 1, attested: true }, now)).rejects.toMatchObject({ code: "OWNER_ACK_REQUIRED" });
    const app = record({ status: "OWNER_CONFIRMED", confirmationVia: "APP", confirmedOwnerId: 20, holdExpiresAt: hold });
    await expect(decideEventRequest(database(app), { kind: "ADMIN", userId: 31 }, ref, { action: "APPROVE", version: 1, attested: true }, now)).rejects.toMatchObject({ code: "SELF_APPROVAL" });
  });

  it("reminds, then alerts the desk, then hands an unaccepted assignment back", () => {
    const row = record({ startsAt: at("2026-12-02T07:00:00Z") });
    const assigned = assign(now);
    expect(partnerSafetyStep(row, [assigned], new Date(now.getTime() + 29 * 60_000))).toBeNull();
    expect(partnerSafetyStep(row, [assigned], new Date(now.getTime() + 30 * 60_000))).toMatchObject({ stage: "ACCEPT", step: "REMIND" });
    const reminded = { action: "PARTNER_REMINDER", createdAt: new Date(now.getTime() + 30 * 60_000), details: { stage: "ACCEPT" } };
    expect(partnerSafetyStep(row, [reminded, assigned], new Date(now.getTime() + 60 * 60_000))).toMatchObject({ step: "ALERT" });
    const alerted = { action: "PARTNER_ESCALATED", createdAt: new Date(now.getTime() + 60 * 60_000), details: { stage: "ACCEPT" } };
    expect(partnerSafetyStep(row, [alerted, reminded, assigned], new Date(now.getTime() + 89 * 60_000))).toBeNull();
    expect(partnerSafetyStep(row, [alerted, reminded, assigned], new Date(now.getTime() + 90 * 60_000))).toMatchObject({ step: "HAND_BACK" });
  });
  it("does not count night hours against the partner for a non-urgent event", () => {
    const row = record({ startsAt: at("2026-12-02T07:00:00Z"), expiresAt: at("2026-11-28T19:00:00Z") });
    expect(partnerSafetyStep(row, [assign(late)], at("2026-11-28T03:00:00Z"))).toBeNull(); // 06:00 EAT
    expect(partnerSafetyStep(row, [assign(late)], at("2026-11-28T06:30:00Z"))).toMatchObject({ step: "REMIND" });
  });
  it("runs on the wall clock when the event is under a day away", () => {
    const row = record({ startsAt: at("2026-11-28T15:00:00Z"), expiresAt: at("2026-11-28T15:00:00Z") });
    expect(partnerSafetyStep(row, [assign(late)], new Date(late.getTime() + 60 * 60_000))).toMatchObject({ step: "ALERT" });
  });
  it("a fresh assignment restarts the clock", () => {
    const row = record({ startsAt: at("2026-12-02T07:00:00Z") });
    const old = { action: "PARTNER_ESCALATED", createdAt: now, details: { stage: "ACCEPT" } };
    const reassigned = assign(new Date(now.getTime() + 5 * 60_000));
    expect(partnerSafetyStep(row, [reassigned, old], new Date(now.getTime() + 20 * 60_000))).toBeNull();
  });
  it("stops once the partner accepted, and alerts the desk when approval is late or the hold is ending", () => {
    const confirmedAt = now;
    const base = record({ status: "OWNER_CONFIRMED", confirmationVia: "APP", ownerConfirmedAt: confirmedAt, startsAt: at("2026-12-02T07:00:00Z"), holdExpiresAt: new Date(now.getTime() + 2 * 3600000) });
    const events = [{ action: "CONFIRM", createdAt: confirmedAt, details: {} }, { action: "ACCEPT", createdAt: new Date(now.getTime() - 60_000), details: {} }];
    expect(partnerSafetyStep(base, events, new Date(now.getTime() + 10 * 60_000))).toBeNull();
    expect(partnerSafetyStep(base, events, new Date(now.getTime() + 30 * 60_000))).toMatchObject({ stage: "APPROVE", step: "REMIND" });
    expect(partnerSafetyStep(base, events, new Date(now.getTime() + 60 * 60_000))).toMatchObject({ stage: "APPROVE", step: "ALERT" });
    const ending = { ...base, holdExpiresAt: new Date(now.getTime() + 20 * 60_000) };
    expect(partnerSafetyStep(ending, events, new Date(now.getTime() + 5 * 60_000))).toMatchObject({ step: "ALERT" });
  });
  it("alerts the desk at once when the owner confirmed and nobody is assigned", () => {
    const row = record({ status: "OWNER_CONFIRMED", confirmationVia: "APP", salesPartnerId: null, ownerConfirmedAt: now, holdExpiresAt: new Date(now.getTime() + 2 * 3600000) });
    expect(partnerSafetyStep(row, [{ action: "CONFIRM", createdAt: now, details: {} }], now)).toMatchObject({ stage: "APPROVE", step: "ALERT", noPartner: true });
  });
  it("leaves direct, approved and phone-recorded requests alone", () => {
    expect(partnerSafetyStep(record({ assisted: false }), [assign(now)], late)).toBeNull();
    expect(partnerSafetyStep(record({ partnerApprovedAt: now }), [assign(now)], late)).toBeNull();
    const called = record({ status: "OWNER_CONFIRMED", confirmationVia: "PARTNER_CALL", holdExpiresAt: new Date(now.getTime() + 60_000) });
    expect(partnerSafetyStep(called, [{ action: "ACCEPT", createdAt: now, details: {} }], now)).toBeNull();
  });
  it("the worker hands an unaccepted assignment back and tells the desk", async () => {
    const db = database(record({ startsAt: at("2026-12-02T07:00:00Z") }));
    db.eventHireRequest.findMany.mockResolvedValue([{ id: 1, propertyId: 7 }]);
    db.eventHireRequestEvent.findMany = vi.fn(async () => [
      { action: "PARTNER_ESCALATED", createdAt: new Date(now.getTime() + 60 * 60_000), details: { stage: "ACCEPT" } }, assign(now)]);
    await runPartnerSafetyNet(db, new Date(now.getTime() + 2 * 3600000));
    expect(db.eventHireRequest.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ salesPartnerId: null }) }));
    expect(db.eventHireRequestEvent.create.mock.calls.map((c: any) => c[0].data.action)).toEqual(["PARTNER_RETURNED"]);
    expect(db.notification.create.mock.calls.map((c: any) => c[0].data.userId)).toEqual([31, 40]);
  });
});
