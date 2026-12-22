// A partner without a line can ask for it once; the admin's answer closes it.
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ notifyAdmins: vi.fn() }));
vi.mock("../lib/notifications.js", () => ({ notifyAdmins: h.notifyAdmins }));
import { lineRefusalBody, requestLine, settleLineRequests } from "../lib/salesLineRequest.js";
import { adminKindOf } from "../lib/adminNotificationKinds.js";

const read = (where: any, key: string) => where.AND.find((x: any) => x.meta.path === `$.${key}`).meta.equals;
function fake(salesLines: string) {
  const rows: any[] = [];
  h.notifyAdmins.mockImplementation(async (kind: string, data: any) => { rows.push({ kind, ...data, resolvedAt: null }); });
  const match = (where: any) => rows.filter((r) => !r.resolvedAt && r.kind === read(where, "notificationKind") && r.salesPartnerId === read(where, "salesPartnerId") && r.line === read(where, "line"));
  return {
    rows,
    salesPartnerProfile: { findUnique: vi.fn(async () => ({ salesLines, agentCode: "NSA-DAR-0001", user: { fullName: "Partner One" } })) },
    notification: {
      findFirst: vi.fn(async ({ where }: any) => match(where)[0] ?? null),
      updateMany: vi.fn(async ({ where, data }: any) => { const m = match(where); m.forEach((r) => Object.assign(r, data)); return { count: m.length }; }),
    },
  };
}
beforeEach(() => vi.clearAllMocks());

describe("asking for a sales line", () => {
  it("tells the partner which line is missing in a form the screen can act on", async () => {
    expect(await lineRefusalBody(fake("TOURS"), 77, "STAYS")).toEqual({
      error: "Stays is not one of your lines. Ask NoLSAF to add it.", code: "SALES_LINE", line: "STAYS", lines: { held: ["TOURS"], requested: [] },
    });
  });
  it("raises one alert, links the partner, and does not repeat it", async () => {
    const db = fake("TOURS");
    expect(await requestLine(db, 77, "STAYS")).toBe("SENT");
    expect(await requestLine(db, 77, "STAYS")).toBe("ALREADY");
    expect(h.notifyAdmins).toHaveBeenCalledTimes(1);
    expect(db.rows[0]).toMatchObject({ salesPartnerId: 77, line: "STAYS", href: "/admin/sales/partners?q=NSA-DAR-0001" });
    expect((await lineRefusalBody(db, 77, "STAYS")).lines.requested).toEqual(["STAYS"]);
    expect(adminKindOf({ meta: { notificationKind: "sales_line_requested" } })).toMatchObject({ requiresAction: true, category: "sales" });
  });
  it("never says asked when the alert was not saved, and never asks for a held line", async () => {
    const db = fake("TOURS");
    h.notifyAdmins.mockImplementation(async () => undefined);
    expect(await requestLine(db, 77, "STAYS")).toBe("FAILED");
    expect(await requestLine(db, 77, "TOURS")).toBe("HELD");
  });
  it("closes only the lines an admin switched on, so the partner can ask again later", async () => {
    const db = fake("TOURS");
    await requestLine(db, 77, "STAYS");
    await requestLine(db, 77, "LONG_STAY");
    await settleLineRequests(db, 77, ["STAYS"], 1);
    expect(db.rows.map((r) => [r.line, Boolean(r.resolvedAt)])).toEqual([["STAYS", true], ["LONG_STAY", false]]);
  });
});
