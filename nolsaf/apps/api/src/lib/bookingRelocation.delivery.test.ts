import { beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ read: vi.fn(), sms: vi.fn(), mail: vi.fn(), issued: vi.fn(), record: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({
  prisma: {
    booking: { findUnique: f.read },
    checkinCode: { update: f.issued },
    guestCodeRequest: { updateMany: f.record },
  },
}));
vi.mock("./sms.js", () => ({ sendSms: f.sms }));
vi.mock("./mailer.js", () => ({ sendMail: f.mail }));
vi.mock("./cache.js", () => ({ invalidateOwnerReports: vi.fn() }));
vi.mock("../services/payouts/release.js", () => ({ onBookingCheckedIn: vi.fn() }));
vi.mock("./nolsafMarketplaceNrms.js", () => ({ updateNoLsafBookingStatus: vi.fn() }));
import { deliverRelocation } from "./bookingRelocation.js";
const job = { owners: [5, 6], requestId: 12, codeId: 77, inbox: true, phone: "+255000000001" };
const booking = {
  status: "CONFIRMED",
  guestPhone: job.phone,
  property: { title: "New Hotel" },
  user: { email: "guest@example.com", phone: "+255000000002" },
  code: { id: 77, status: "ACTIVE", code: "ABCD2345" },
  checkIn: new Date("2030-04-01"),
  checkOut: new Date("2030-04-03"),
  totalAmount: 400000,
};
beforeEach(() => {
  vi.clearAllMocks();
  f.read.mockResolvedValue(booking);
  f.sms.mockResolvedValue({ success: true, provider: "africastalking" });
  f.mail.mockResolvedValue({ success: true, provider: "smtp" });
});
it("sends the current code to the booked phone and directs the account to My Bookings", async () => {
  expect(await deliverRelocation(2, job)).toMatchObject({ sent: true, emailSent: true, needsReview: false });
  expect(f.sms).toHaveBeenCalledWith(
    job.phone,
    expect.stringContaining("ABCD2345"),
    expect.objectContaining({ sensitiveContent: true }),
  );
  expect(f.sms.mock.calls[0][1]).toContain("New Hotel");
  expect(f.mail.mock.calls[0][2]).toContain("My Bookings");
  expect(f.mail.mock.calls[0][2]).not.toContain("ABCD2345");
  expect(f.record.mock.calls[0][0].data).toMatchObject({ status: "SENT", channel: "SMS" });
});
it.each(["console", "suppressed"])("keeps the request open for %s delivery", async (provider) => {
  f.sms.mockResolvedValue({ success: true, provider });
  f.mail.mockResolvedValue({ success: true, provider });
  expect(await deliverRelocation(2, job)).toMatchObject({ sent: false, emailSent: false, needsReview: true });
  expect(f.record).not.toHaveBeenCalled();
  expect(f.issued).not.toHaveBeenCalled();
});
it("does not redirect a missing booked number to a changed account phone", async () => {
  f.read.mockResolvedValue({ ...booking, guestPhone: null });
  expect(await deliverRelocation(2, { ...job, phone: null })).toMatchObject({ sent: false, inbox: true });
  expect(f.sms).not.toHaveBeenCalled();
  expect(f.record.mock.calls[0][0].data.channel).toBe("IN_APP");
});
it("never sends a superseded code", async () => {
  await deliverRelocation(2, { ...job, codeId: 78 });
  expect(f.sms).not.toHaveBeenCalled();
  expect(f.mail).not.toHaveBeenCalled();
});
it("keeps failed SMS in the queue even if the email succeeds", async () => {
  f.sms.mockRejectedValue(new Error("offline"));
  expect(await deliverRelocation(2, job)).toMatchObject({ sent: false, emailSent: true, needsReview: true });
  expect(f.record).not.toHaveBeenCalled();
});
