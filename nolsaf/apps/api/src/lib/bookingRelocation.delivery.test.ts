import { beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ read: vi.fn(), sms: vi.fn(), mail: vi.fn(), issued: vi.fn(), record: vi.fn(), people: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({
  prisma: {
    booking: { findUnique: f.read },
    checkinCode: { update: f.issued },
    guestCodeRequest: { updateMany: f.record },
    user: { findMany: f.people },
  },
}));
vi.mock("./sms.js", () => ({ sendSms: f.sms }));
vi.mock("./mailer.js", () => ({ sendMail: f.mail }));
vi.mock("./cache.js", () => ({ invalidateOwnerReports: vi.fn() }));
vi.mock("../services/payouts/release.js", () => ({ onBookingCheckedIn: vi.fn() }));
vi.mock("./nolsafMarketplaceNrms.js", () => ({ updateNoLsafBookingStatus: vi.fn() }));
import { deliverRelocation } from "./bookingRelocation.js";
const job = { owners: [5, 6], requestId: 12, codeId: 77, inbox: true, phone: "+255000000001", fromTitle: "Old Hotel", ownerNet: 360000 };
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
  f.people.mockResolvedValue([]);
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
it("tells both owners by SMS and email, and never gives them the code", async () => {
  f.people.mockResolvedValue([
    { id: 5, name: "Asha", phone: "+255000000005", email: "old@example.com" },
    { id: 6, name: "Juma", phone: "+255000000006", email: "gone@deleted.invalid" },
  ]);
  expect((await deliverRelocation(2, job)).owners).toEqual({ oldOwner: true, newOwner: true });
  const to = (phone: string) => f.sms.mock.calls.find((call) => call[0] === phone)?.[1];
  expect(to("+255000000005")).toMatch(/Old Hotel.*moved to another place.*no longer works/);
  expect(to("+255000000005")).not.toContain("New Hotel");
  expect(to("+255000000006")).toMatch(/New Hotel.*Do not charge them.*TZS 360,000/);
  for (const phone of ["+255000000005", "+255000000006"]) expect(to(phone)).not.toContain("ABCD2345");
  expect(f.mail.mock.calls.map((call) => call[0])).toEqual(expect.arrayContaining(["old@example.com"]));
  expect(f.mail.mock.calls.map((call) => call[0])).not.toContain("gone@deleted.invalid");
});
it("says which owner was not reached, and the guest is still told", async () => {
  f.people.mockResolvedValue([{ id: 6, name: "Juma", phone: null, email: null }]);
  expect(await deliverRelocation(2, job)).toMatchObject({ sent: true, owners: { oldOwner: false, newOwner: false } });
});
