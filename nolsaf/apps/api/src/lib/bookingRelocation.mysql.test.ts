import { expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { caseAction, caseHistory, changeCase, inspectReplacement, nearby } from "./bookingRelocation.js";

vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));
vi.mock("./bookingCodeService.js", () => ({ sendBookingCodeNotification: vi.fn() }));
vi.mock("./cache.js", () => ({ invalidateOwnerReports: vi.fn() }));

// Runs only against a deliberately selected local database. All writes including notifications roll back.
it.runIf(process.env.RELOCATION_MYSQL_TEST === "1")(
  "persists case decisions and transfers one paid stay atomically",
  async () => {
    const url = new URL(process.env.DATABASE_URL!);
    expect(["localhost", "127.0.0.1"]).toContain(url.hostname);
    const prisma = new PrismaClient({
      adapter: new PrismaMariaDb({
        host: url.hostname,
        port: Number(url.port || 3306),
        user: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
        database: url.pathname.slice(1),
        connectionLimit: 2,
      }),
    });
    const tag = randomUUID();
    const rollback = new Error("ROLLBACK_FIXTURE");
    try {
      await prisma
        .$transaction(
          async (db) => {
            const person = (role: string) => db.user.create({ data: { name: "Fixture " + tag, role } });
            const admin = await person("ADMIN"),
              guest = await person("CUSTOMER"),
              first = await person("OWNER"),
              second = await person("OWNER");
            const property = (ownerId: number, price: number) =>
              db.property.create({
                data: {
                  ownerId,
                  title: tag + " " + price,
                  type: "HOTEL",
                  status: "APPROVED",
                  basePrice: price,
                  latitude: -6.8,
                  longitude: 39.2,
                  totalBedrooms: 2,
                  services: { commissionPercent: 0 },
                },
              });
            const source = await property(first.id, 100000),
              target = await property(second.id, 120000);
            await db.property.update({
              where: { id: target.id },
              data: {
                description: "Garden hotel",
                roomsSpec: [
                  { code: "Double", roomType: "Double", pricePerNight: 110000, roomsCount: 1 },
                  {
                    code: "Suite",
                    roomType: "Suite",
                    pricePerNight: 120000,
                    roomsCount: 1,
                    beds: { king: 1 },
                    roomImages: ["https://example.com/suite.jpg"],
                    amenities: ["Balcony"],
                  },
                ],
              },
            });
            const b = await db.booking.create({
              data: {
                propertyId: source.id,
                userId: guest.id,
                status: "CONFIRMED",
                totalAmount: 100000,
                checkIn: new Date("2098-01-01"),
                checkOut: new Date("2098-01-02"),
              },
            });
            const inv = await db.invoice.create({
              data: {
                ownerId: first.id,
                bookingId: b.id,
                status: "PAID",
                invoiceNumber: "INV-" + tag,
                total: 100000,
                paymentRef: tag,
              },
            });
            await db.paymentEvent.create({
              data: { invoiceId: inv.id, provider: "FIXTURE", eventId: tag, status: "SUCCESS", amount: 100000 },
            });
            await db.checkinCode.create({ data: { bookingId: b.id, code: tag.slice(0, 12), codeHash: tag } });
            const req = { user: { id: admin.id, role: "ADMIN" }, headers: {} } as any;
            const act = (body: unknown) => changeCase(db, req, b.id, caseAction.parse(body));
            await act({
              action: "OPEN",
              version: b.updatedAt.toISOString(),
              reason: "Reported refusal",
              refusal: true,
            });
            const history = async () => (await caseHistory(db, b.id))[0];
            const caseId = (await history()).id;
            await act({ action: "SEARCH", caseId, revision: 0 });
            await expect(act({ action: "CLOSE", caseId, revision: 0, note: "Old view" })).rejects.toThrow(/changed/);
            const query = { guests: 1, children: 0, radius: 5 };
            const { options } = await nearby(db, b.id, { ...query, q: target.title, page: 0 });
            expect(options).toHaveLength(2);
            const detail = await inspectReplacement(db, b.id, target.id, { ...query, q: target.title, page: 0 });
            expect(detail.description).toBe("Garden hotel");
            expect(detail.rooms.map((room) => room.roomCode)).toEqual(["Double", "Suite"]);
            expect(detail.rooms[1]).toMatchObject({
              beds: "1 King",
              photos: ["https://example.com/suite.jpg"],
              amenities: ["Balcony"],
            });
            const { propertyId, ownerId, roomCode, listTotal, ownerNet } = detail.rooms[1];
            const offer = { action: "OFFER", caseId, ...query, propertyId, ownerId, roomCode, listTotal, ownerNet };
            await act({ ...offer, revision: 1 });
            await act({
              action: "RESPOND",
              caseId,
              revision: 2,
              offerId: (await history()).offers[0].id,
              party: "OWNER",
              accepted: false,
              note: "No rooms available",
            });
            expect((await history()).status).toBe("SEARCHING");
            await act({ ...offer, revision: 3 });
            const offerId = (await history()).offers[0].id;
            const reply = { action: "RESPOND", caseId, offerId, accepted: true, note: "Approved on call" };
            await act({ ...reply, party: "OWNER", revision: 4 });
            await act({ ...reply, party: "GUEST", revision: 5 });
            await act({ action: "CONFIRM", caseId, offerId, revision: 6 });
            await act({ action: "REVIEW", caseId, revision: 7, finding: "UNJUSTIFIED", note: "Evidence reviewed" });
            await act({
              action: "RECONCILE",
              caseId,
              revision: 8,
              compensation: 0,
              recovery: 0,
              note: "No adjustment",
            });
            const saved = await history();
            expect(saved).toMatchObject({ active: null, status: "RELOCATED", unjustifiedCount: 1 });
            expect(saved.offers.map((o) => o.status)).toEqual(["CONFIRMED", "OWNER_DECLINED"]);
            expect(Number(saved.settlement?.difference)).toBe(20000);
            expect(Number(saved.settlement?.guestDue)).toBe(0);
            expect(saved.settlement?.reconciledAt).toBeInstanceOf(Date);
            const moved = await db.booking.findUniqueOrThrow({
              where: { id: b.id },
              include: { invoices: { include: { paymentEvents: true } }, code: true },
            });
            expect(moved.propertyId).toBe(target.id);
            expect(moved.roomCode).toBe("Suite");
            expect(moved.invoices).toHaveLength(1);
            expect(moved.invoices[0]).toMatchObject({
              id: inv.id,
              ownerId: second.id,
              paymentRef: tag,
              paymentEvents: [{ eventId: tag }],
            });
            expect(moved.code?.code).not.toBe(tag.slice(0, 12));
            throw rollback;
          },
          { isolationLevel: "Serializable", timeout: 30000 },
        )
        .catch((e) => {
          if (e !== rollback) throw e;
        });
      expect(await prisma.invoice.count({ where: { paymentRef: tag } })).toBe(0);
    } finally {
      await prisma.$disconnect();
    }
  },
  45000,
);
