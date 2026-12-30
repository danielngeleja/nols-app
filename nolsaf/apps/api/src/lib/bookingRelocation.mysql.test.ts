import { expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { caseAction, caseHistory, changeCase, pickPlace } from "./bookingRelocation.js";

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
                  services: { commissionPercent: 10 },
                  regionName: "DAR-ES-SALAAM",
                },
              });
            const source = await property(first.id, 100000),
              target = await property(second.id, 120000);
            await db.property.update({
              where: { id: target.id },
              data: {
                description: "Garden hotel",
                roomsSpec: [
                  { code: "Double", roomType: "Double", pricePerNight: 90000, roomsCount: 1 },
                  {
                    code: "Suite",
                    roomType: "Suite",
                    pricePerNight: 100000,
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
            const checker = await person("ADMIN"), other = { ...req, user: { id: checker.id, role: "ADMIN" } } as any;
            const act = (body: unknown, who = req) => changeCase(db, who, b.id, caseAction.parse(body), [], { code: true });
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
            const query = { guests: 1, children: 0 };
            // The cheaper Double fits 80% to 120% of the 100,000 paid; the Suite is dearer.
            const found = await pickPlace(db, b.id, query);
            expect(found).toMatchObject({ propertyId: target.id, roomCode: "Double", refund: 1000, radius: 3 });
            expect(await pickPlace(db, b.id, query, [target.id])).toBeNull();
            const suite = { roomCode: "Suite", listTotal: 110000, ownerNet: 95454.54 };
            const offer = { action: "OFFER", caseId, ...query, radius: 3, propertyId: target.id, ownerId: second.id, ...suite };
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
            // The first owner has not answered: another admin has to check before the guest leaves.
            await act({ action: "VOUCH", caseId, revision: 6, note: "Called both of them" }, other);
            await act({ action: "CONFIRM", caseId, offerId, revision: 7 });
            await expect(act({ action: "REVIEW", caseId, revision: 8, finding: "UNJUSTIFIED", note: "Mine" })).rejects.toThrow(/another admin/);
            await act({ action: "REVIEW", caseId, revision: (await history()).revision, finding: "UNJUSTIFIED", note: "Evidence reviewed" }, other);
            await act({
              action: "RECONCILE",
              caseId,
              revision: (await history()).revision,
              note: "No adjustment",
            }, other);
            const saved = await history();
            expect(saved).toMatchObject({ active: null, status: "RELOCATED", unjustifiedCount: 1 });
            expect(saved.offers.map((o) => o.status)).toEqual(["CONFIRMED", "OWNER_DECLINED"]);
            expect(Number(saved.settlement?.difference)).toBe(10000);
            expect(Number(saved.settlement?.compensation)).toBe(4545.45);
            expect(Number(saved.settlement?.recovery)).toBe(9090.91);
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
              netPayable: expect.objectContaining({}),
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
