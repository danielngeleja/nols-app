import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: 3, role: "OWNER" },
  db: { tenancy: { findFirst: vi.fn() }, tenancyEvent: { count: vi.fn(), create: vi.fn() } } as any,
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
import { photosRoute } from "./tenancyRoutes.js";

const app = express();
app.use(express.json());
app.use((req: any, _res, next) => { req.user = h.user; next(); });
app.post("/landlord/:ref", photosRoute("LANDLORD"));
app.post("/tenant/:ref", photosRoute("TENANT"));
const REF = "tn_abcdefghijklmnopqrstuv";
const photo = (folder: string) => `https://res.cloudinary.com/nolsaf/image/upload/v1/${folder}/home.jpg`;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "nolsaf");
  h.db.tenancy.findFirst.mockResolvedValue({ id: 7, publicRef: REF, landlordId: 3, tenantId: 20, status: "ACTIVE" });
  h.db.tenancyEvent.count.mockResolvedValue(0);
});

describe("condition photos", () => {
  it.each([["landlord", "OWNER", 3], ["tenant", "CUSTOMER", 20], ["tenant", "AGENT", 20]])("saves what the %s (%s) uploaded", async (side, role, id) => {
    h.user = { id, role };
    await request(app).post(`/${side}/${REF}`).send({ urls: [photo("uploads")] }).expect(200, { ok: true, added: 1 });
  });
  it("still refuses photos from anywhere else", async () => {
    h.user = { id: 3, role: "OWNER" };
    for (const url of ["https://evil.example/uploads/a.jpg", photo("driver-documents")]) {
      await request(app).post(`/landlord/${REF}`).send({ urls: [url] }).expect(400);
    }
    expect(h.db.tenancyEvent.create).not.toHaveBeenCalled();
  });
  it("counts each side's photo sets on their own", async () => {
    h.user = { id: 3, role: "OWNER" };
    h.db.tenancyEvent.count.mockImplementation(async ({ where }: any) => (where.actorRole === "LANDLORD" ? 0 : 20));
    await request(app).post(`/landlord/${REF}`).send({ urls: [photo("uploads")] }).expect(200);
  });
});
