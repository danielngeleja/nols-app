import { beforeEach, describe, expect, it, vi } from "vitest";

// The engine's own rules are tested in bookingRelocation.test.ts. Here: what a guest or an owner can make it do.
const { db, engine, tell, words } = vi.hoisted(() => {
  const db: any = {};
  return { db, words: new Map<number, any>(), engine: { changeCase: vi.fn(), loadStay: vi.fn(), pickPlaces: vi.fn(), spent: vi.fn(), deliverRelocation: vi.fn() }, tell: { askFirstOwner: vi.fn(), askGuest: vi.fn(), askNewOwner: vi.fn(), publishTold: vi.fn(), tellGuest: vi.fn() } };
});
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("./bookingRelocation.js", () => ({ ...engine, NoPin: class extends Error {} }));
vi.mock("./bookingRelocationNotices.js", () => tell);
vi.mock("./notifications.js", () => ({ notifyAdmins: vi.fn() }));
vi.mock("./audit.js", () => ({ auditOrThrow: vi.fn() }));
vi.mock("./cache.js", () => ({ invalidateOwnerReports: vi.fn() }));
vi.mock("./moveGuards.js", async (real) => ({ ...(await real<any>()), ownerWords: vi.fn(async () => words), watchMoves: vi.fn() }));
import { guestMove, movePlaces, moveView, newOwnerAnswers, ownerCannotHost, type GuestAct } from "./selfMove.js";

const GUEST = 88, HOST = 11, NEW_HOST = 22;
const as = (id: number) => ({ user: { id } }) as any, soon = new Date("2099-01-01"), people = { guests: 2, children: 0 };
const place = (change = {}) => ({ propertyId: 3, ownerId: NEW_HOST, title: "New", roomCode: "A", km: 2, listTotal: 90000, ownerNet: 80000, refund: 10000, gives: 0, radius: 3, ...change });
let row: any, used: any, past: any[], offer: any;
const did = () => engine.changeCase.mock.calls.map((call) => call[3].action);
const say = (said: "CAN_HOST" | "CANNOT_HOST" | null, checkedAt: Date | null = null) => words.set(1, { said, at: null, checkedAt, checkedBy: null });

beforeEach(() => {
  vi.clearAllMocks(); words.clear();
  row = { id: 1, revision: 1, status: "SEARCHING", openedBy: GUEST, fromOwnerId: HOST, fromTitle: "Old", createdAt: new Date("2026-01-01"), paid: 100000, booking: { id: 7, userId: GUEST, checkIn: soon, checkOut: soon, roomsQty: 1 }, offers: [] };
  used = { moved: false, skipped: 0, refused: 0, seen: [] }; past = []; offer = { id: 9, ownerId: NEW_HOST };
  engine.spent.mockImplementation(async () => used); engine.pickPlaces.mockImplementation(async () => [place()]); engine.loadStay.mockResolvedValue({});
  engine.changeCase.mockImplementation(async (_db: any, _req: any, _id: any, input: any) => {
    if (input.action === "RESPOND" && input.accepted) row.status = "READY";
    return input.action === "CONFIRM" ? { owners: [HOST, NEW_HOST] } : undefined;
  });
  Object.assign(db, {
    $transaction: vi.fn(async (run: any) => run(db)),
    booking: { findUniqueOrThrow: vi.fn(async () => ({ updatedAt: soon })), findUnique: vi.fn(async () => ({ property: { title: "Old" } })) },
    bookingRelocation: { findFirst: vi.fn(async () => row), findFirstOrThrow: vi.fn(async () => row), findMany: vi.fn(async () => past) },
    bookingRelocationOffer: { findFirst: vi.fn(async () => offer), create: vi.fn() },
    property: { findMany: vi.fn(async () => [{ id: 3, title: "New", type: "HOTEL", district: "ILALA", regionName: "DAR", nrmsBookingKey: "k", photos: [], images: [] }]) },
  });
});
const choose = async (key?: string) => guestMove(as(GUEST), 7, { action: "CHOOSE", key: key ?? (await movePlaces(7, people))[0].key, ...people });

describe("a guest moves their own stay", () => {
  it("shows no place while the host is silent, however long that takes", async () => {
    await expect(movePlaces(7, people)).rejects.toThrow(/not answered/);
    await expect(guestMove(as(GUEST), 7, { action: "NONE", note: "", ...people })).rejects.toThrow(/not answered/);
    expect((await moveView(7)).stage).toBe("ASKING"); expect(engine.changeCase).not.toHaveBeenCalled();
  });
  it("shows no place when the host says they can host, until an admin checked", async () => {
    say("CAN_HOST");
    await expect(movePlaces(7, people)).rejects.toThrow(/not answered/);
    expect((await moveView(7)).stage).toBe("DISPUTED");
    say("CAN_HOST", new Date());
    expect(await movePlaces(7, people)).toHaveLength(1);
  });
  it("moves at once to a place that costs no more, with nobody else to ask", async () => {
    say("CANNOT_HOST");
    expect(await choose()).toEqual({ moved: true });
    expect(did()).toEqual(["OFFER", "RESPOND", "CONFIRM"]);
    expect(engine.changeCase.mock.calls.every((call) => call[5].self === true)).toBe(true);
  });
  it("waits for the new host when they earn less", async () => {
    say("CANNOT_HOST"); engine.pickPlaces.mockResolvedValue([place({ listTotal: 110000, refund: 0, gives: 5000 })]);
    expect(await choose()).toEqual({ moved: false });
    expect(did()).toEqual(["OFFER"]); expect(tell.askNewOwner).toHaveBeenCalledWith(7);
  });
  it("refuses a made-up place, and one whose price changed since it was shown", async () => {
    say("CANNOT_HOST");
    await expect(choose("A".repeat(22))).rejects.toThrow(/changed or was just taken/);
    const [{ key }] = await movePlaces(7, people);
    engine.pickPlaces.mockResolvedValue([place({ listTotal: 95000 })]);
    await expect(choose(key)).rejects.toThrow(/changed or was just taken/);
    expect(engine.changeCase).not.toHaveBeenCalled();
  });
  it("hides ids, owners and what the owner earns", async () => {
    say("CANNOT_HOST");
    expect(JSON.stringify(await movePlaces(7, people))).not.toMatch(/ownerNet|ownerId|propertyId|"id"|80000/);
  });
  it("asks for one refund, and keeps the places they turned down", async () => {
    say("CANNOT_HOST");
    await guestMove(as(GUEST), 7, { action: "NONE", note: "", ...people });
    expect(did()).toEqual(["REFUND"]);
    expect(db.bookingRelocationOffer.create.mock.calls[0][0].data).toMatchObject({ status: "GUEST_DECLINED", propertyId: 3 });
    row.status = "REFUND_REQUIRED";
    await expect(guestMove(as(GUEST), 7, { action: "NONE", note: "", ...people })).rejects.toThrow(/changed a moment ago/);
  });
  it("starts twice at most, and never after a move", async () => {
    const start: GuestAct = { action: "START", why: "CLOSED", note: "" }, mine = { openedBy: GUEST, booking: { userId: GUEST } };
    past = [mine, { ...mine, openedBy: 55 }]; await guestMove(as(GUEST), 7, start);
    expect(did()).toEqual(["OPEN"]); expect(tell.askFirstOwner).toHaveBeenCalledWith(7);
    past = [mine, mine]; await expect(guestMove(as(GUEST), 7, start)).rejects.toThrow(/call NoLSAF/);
    past = []; used.moved = true; await expect(guestMove(as(GUEST), 7, start)).rejects.toThrow(/call NoLSAF/);
  });
  it("cannot call the move off once the host gave them up", async () => {
    say("CANNOT_HOST");
    await expect(guestMove(as(GUEST), 7, { action: "STOP" })).rejects.toThrow(/cannot be stopped/);
    words.clear(); await guestMove(as(GUEST), 7, { action: "STOP" });
    expect(did()).toEqual(["CLOSE"]);
  });
});

describe("the hosts", () => {
  it("the first one says no, and the guest can choose at once", async () => {
    row.openedBy = HOST;
    await ownerCannotHost(as(HOST), 7, { why: "REPAIRS", note: "" });
    expect(did()).toEqual(["OPEN"]); expect(tell.tellGuest.mock.calls[0][5]).toBe("CHOOSE");
  });
  it("only the asked one answers for a new place, and their yes finishes it", async () => {
    say("CANNOT_HOST");
    await expect(newOwnerAnswers(as(23), 7, 9, true)).rejects.toThrow(/changed/);
    await expect(newOwnerAnswers(as(NEW_HOST), 7, 8, true)).rejects.toThrow(/changed/);
    expect(engine.changeCase).not.toHaveBeenCalled();
    await newOwnerAnswers(as(NEW_HOST), 7, 9, true);
    expect(did()).toEqual(["RESPOND", "CONFIRM"]);
  });
  it("their yes does not move a guest whose first host disputes it", async () => {
    say("CAN_HOST");
    await newOwnerAnswers(as(NEW_HOST), 7, 9, true);
    expect(did()).toEqual(["RESPOND"]);
  });
});
