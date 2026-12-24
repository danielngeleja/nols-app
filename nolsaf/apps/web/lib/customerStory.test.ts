import { describe, expect, it } from "vitest";
import { customerStory, landingTab, shortDay, shortTzs, type StoryInput } from "./customerStory";

const now = new Date("2026-12-24T09:00:00Z");
const base: StoryInput = { createdAt: "2026-12-23T08:00:00Z", contactConfirmed: true, warnings: [], canCall: true, canEmail: true, bookings: [], activities: [], records: 0, settled: 0, canceled: 0, now };
const attempt = (attemptState: string, createdAt = "2026-12-23T10:00:00Z") => ({ status: "NEW", attemptState, checkIn: "2027-01-02", createdAt });
const done = (s: ReturnType<typeof customerStory>) => s.steps.filter((x) => x.done).map((x) => x.key).join();

describe("customer story", () => {
  it("shows a new customer without alarm", () => {
    expect(customerStory(base)).toMatchObject({ line: "Nothing booked yet", alert: false, stop: null, action: "call" });
  });
  it("shows where a customer stopped, and only says pay when payment was reached", () => {
    const s = customerStory({ ...base, bookings: [attempt("EXPIRED_UNPAID")] });
    expect(s).toMatchObject({ line: "Tried to pay once, 23 Dec", stop: "confirmed", alert: true, action: "call" });
    expect(done(s)).toBe("joined,contact,started");
    expect(customerStory({ ...base, bookings: [attempt("ABANDONED"), attempt("ABANDONED")] }).line).toBe("Started to book 2 times, last 23 Dec");
  });
  it("puts a payment that needs review above confirmed bookings", () => {
    expect(customerStory({ ...base, records: 2, settled: 2, bookings: [attempt("PAYMENT_REVIEW")] })).toMatchObject({ action: "attempts", alert: true, stop: null });
  });
  it("tells a regular guest's bookings, money and next trip", () => {
    const s = customerStory({ ...base, records: 7, settled: 6, canceled: 1, settledTzs: 1_290_000, bookings: [
      { status: "CONFIRMED", checkIn: "2027-01-05T10:00:00Z", createdAt: "2026-12-01", property: { city: "Arusha" } },
      { status: "CONFIRMED", checkIn: "2026-12-28T10:00:00Z", createdAt: "2026-12-01", property: { city: "", regionName: "Zanzibar" } },
      { status: "CHECKED_OUT", checkIn: "2026-05-01", createdAt: "2026-04-01" }] });
    expect(s).toMatchObject({ line: "6 confirmed, TSh 1.2M. Next: Zanzibar, 28 Dec", alert: false, stop: null });
    expect(done(s)).toBe("joined,contact,started,confirmed,travelled");
  });
  it("puts suspension first, then warnings", () => {
    const odd = { ...base, contactConfirmed: false, warnings: ["Throwaway email", "Phone number cannot exist"] };
    expect(customerStory(odd)).toMatchObject({ line: "Throwaway email. Phone number cannot exist.", action: "security", stop: "contact" });
    expect(customerStory({ ...odd, suspendedAt: "2026-12-20T08:00:00Z" })).toMatchObject({ action: "restore", line: "Suspended 20 Dec. Cannot sign in." });
  });
  it("never offers a call to a number that cannot ring", () => {
    expect(customerStory({ ...base, canCall: false }).action).toBe("email");
    expect(customerStory({ ...base, canCall: false, canEmail: false }).action).toBeNull();
  });
  it("tells open requests from canceled ones", () => {
    expect(customerStory({ ...base, records: 2, canceled: 2 })).toMatchObject({ line: "2 canceled, nothing confirmed", alert: true });
    expect(customerStory({ ...base, records: 3, canceled: 1 })).toMatchObject({ line: "2 waiting to be confirmed", alert: false });
  });
  it("counts a finished tour as travelled, but not a review", () => {
    expect(done(customerStory({ ...base, records: 1, settled: 1, activities: [{ type: "TOUR_BOOKING", status: "COMPLETED" }] }))).toContain("travelled");
    expect(done(customerStory({ ...base, activities: [{ type: "PROPERTY_REVIEW", status: "COMPLETED" }] }))).not.toContain("travelled");
  });
  it("opens where there is something to see, and writes short dates and money", () => {
    expect(landingTab({ stays: 0, attempts: 1, tours: 0, transport: 0, groups: 0 })).toBe("attempts");
    expect(landingTab({ stays: 0, attempts: 1, tours: 2, transport: 0, groups: 0 })).toBe("tours");
    expect(landingTab({ stays: 0, attempts: 0, tours: 0, transport: 0, groups: 0 })).toBe("stays");
    expect(shortDay("2026-12-31T22:00:00Z", now)).toBe("1 Jan 2027");
    expect(shortTzs(1_990_000)).toBe("TSh 1.9M");
    expect(shortTzs(85_000)).toBe("TSh 85,000");
  });
});
