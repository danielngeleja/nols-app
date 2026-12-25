import { expect, it, vi } from "vitest";
vi.mock("@/utils/html", () => ({ escapeHtml: (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), escapeAttr: (s: unknown) => String(s ?? "").replace(/"/g, "&#34;") }));
import { change, eventReportHtml, lessonInWords, valueChange } from "./eventReport";

const report: any = {
  event: { key: "k", name: "Kili <run> 2027", startsOn: "2027-02-28", endsOn: "2027-02-28", expected: null }, settled: false, settlesOn: "2027-03-07", commission: 48_000,
  insights: { steps: { visited: 1240, viewed: 300, booked: 20, paid: 18, waiting: 1, cancelled: 1 }, nights: 40, paidStays: 18, value: [{ currency: "TZS", amount: 480_000 }], earned: [], owners: { opened: 9, started: 3, checked: 2, joined: 1, newPlaces: 4 }, partners: [{ key: "0", label: "Asha", people: 9, paid: 3 }], sources: [{ key: "0", label: "whatsapp", people: 9, paid: 3 }], stays: [] },
  cities: [{ region: "Moshi", venue: null, wanted: 20, ready: 12, hosted: 9, stays: 14, fromPage: 8 }], lead: { d60: 1, d30: 2, d14: 3, d7: 4, last: 5, during: 3 },
  groups: { requests: 2, people: 61, answered: 1, confirmed: 1 }, before: { name: "Kili run 2026", visited: 620, paid: 9, nights: 20, value: [{ currency: "TZS", amount: 240_000 }] }, lessons: [{ kind: "LATE", count: 12, of: 18 }, { kind: "NEW_KIND", count: 0, of: 0 }],
};

it("prints every part with safe names, and says while money may still move", () => {
  const html = eventReportHtml(report, { ref: "EVT-1", logoUrl: "/l.png", printedAt: "1 Mar 2027, 09:00 EAT", printedBy: "Daniel", role: "Administrator", qr: null, barcode: null });
  for (const text of ["1,240", "TSh 480,000", "TSh 48,000", "Moshi", "WhatsApp", "Asha", "May change until 7 March 2027", "2 groups with 61 people: 1 got an offer", "12 of 18 paid stays were booked in the last two weeks", "9 at Kili run 2026"]) expect(html).toContain(text);
  expect(html).not.toContain("<run>"); expect(html).not.toMatch(/undefined|NaN|—/);
});
it("compares only what can be compared", () => {
  expect(change(18, 9)).toEqual({ up: true, text: "100%" }); expect(change(5, 10)).toEqual({ up: false, text: "50%" }); expect(change(5, 0)).toBeNull(); expect(change(5, 5)?.text).toBe("Same");
  expect(valueChange([{ currency: "TZS", amount: 1 }], [{ currency: "USD", amount: 1 }])).toBeNull();
});
it("words every lesson the server may send", () => {
  for (const kind of ["NO_PLACES", "MORE_PLACES", "EMPTY_PLACES", "FEW_VISITS", "NOT_BOOKED", "NOT_PAID", "GROUPS", "LATE", "EARLY", "ONE_PARTNER"]) expect(lessonInWords({ kind, region: "Moshi", count: 0, of: 5 })).not.toBeNull();
});
