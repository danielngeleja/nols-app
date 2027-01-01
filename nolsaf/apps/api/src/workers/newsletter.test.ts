import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: {
    newsletterIssue: { updateMany: vi.fn(), findMany: vi.fn() },
    newsletterSubscriber: { findMany: vi.fn(), findUnique: vi.fn() },
    newsletterDelivery: { findMany: vi.fn(), createMany: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    $transaction: vi.fn(),
  },
  sendMail: vi.fn(), ready: vi.fn(),
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../lib/mailer.js", () => ({ sendMail: h.sendMail, mailReady: h.ready }));
import { issueEmail } from "../lib/newsletterMail.js";
import { listNextReaders, runNewsletter } from "./newsletter.js";

const NOW = new Date("2027-01-01T09:00:00Z"), token = "b".repeat(64);
const issue = { id: 2, subject: "New year", body: "Hello.\n\nNew stays.", photoUrl: null, button: "STAYS", state: "SENDING", cursorId: 0, listedAt: NOW } as any;
const row = { id: 5, issueId: 2, subscriberId: 7, issue };
const saved = () => h.db.newsletterDelivery.updateMany.mock.calls.map(([call]: any) => call).filter((call: any) => call.where.id === 5).at(-1).data;

beforeEach(() => {
  vi.resetAllMocks();
  process.env.FRONTEND_URL = "https://www.nolsaf.com"; delete process.env.NEWSLETTER_DAILY_MAX;
  h.ready.mockReturnValue(true);
  h.db.$transaction.mockImplementation((work: any) => work(h.db));
  for (const table of [h.db.newsletterIssue, h.db.newsletterDelivery]) table.updateMany.mockResolvedValue({ count: 1 });
  h.db.newsletterIssue.findMany.mockResolvedValue([issue]);
  h.db.newsletterDelivery.findMany.mockResolvedValue([row]);
  h.db.newsletterDelivery.count.mockResolvedValue(0);
  h.db.newsletterSubscriber.findUnique.mockResolvedValue({ email: "a@example.com", status: "SUBSCRIBED", unsubscribeToken: token });
  h.sendMail.mockResolvedValue({ success: true, provider: "resend" });
});

describe("sending a newsletter", () => {
  it("lists confirmed readers only, once", async () => {
    h.db.newsletterSubscriber.findMany.mockResolvedValue([{ id: 7 }, { id: 9 }]);
    await expect(listNextReaders({ ...issue, listedAt: null })).resolves.toBe(2);
    expect(h.db.newsletterSubscriber.findMany.mock.calls[0][0].where).toEqual({ status: "SUBSCRIBED", id: { gt: 0 } });
    h.db.newsletterIssue.updateMany.mockResolvedValue({ count: 0 });
    await expect(listNextReaders({ ...issue, listedAt: null })).resolves.toBe(0);
    expect(h.db.newsletterDelivery.createMany).toHaveBeenCalledTimes(1);
  });
  it("carries the reader's own unsubscribe link, in the email and for one click", async () => {
    await runNewsletter(NOW, 0);
    const [to, , html, , options] = h.sendMail.mock.calls[0], link = `https://www.nolsaf.com/api/public/newsletter/unsubscribe?token=${token}`;
    expect(to).toBe("a@example.com");
    expect(html).toContain(link);
    expect(options.headers["List-Unsubscribe"]).toBe(`<${link}>`);
    expect(saved().state).toBe("SENT");
  });
  it("skips someone who left after it was listed", async () => {
    h.db.newsletterSubscriber.findUnique.mockResolvedValue({ email: "a@example.com", status: "UNSUBSCRIBED", unsubscribeToken: token });
    await runNewsletter(NOW, 0);
    expect(h.sendMail).not.toHaveBeenCalled();
    expect(saved()).toEqual({ state: "SKIPPED", reason: "LEFT" });
  });
  it("leaves room for codes and bookings: at most 50 a day unless set higher", async () => {
    h.db.newsletterDelivery.count.mockResolvedValue(50);
    await runNewsletter(NOW, 0);
    expect(h.sendMail).not.toHaveBeenCalled();
    process.env.NEWSLETTER_DAILY_MAX = "500";
    await runNewsletter(NOW, 0);
    expect(h.sendMail).toHaveBeenCalledTimes(1);
  });
  it("does nothing without an email service", async () => {
    h.ready.mockReturnValue(false);
    await runNewsletter(NOW, 0);
    expect(h.db.newsletterIssue.updateMany).not.toHaveBeenCalled();
  });
  it("keeps the reader in line and rests when the service is full, and records other failures", async () => {
    h.sendMail.mockRejectedValueOnce(new Error("Resend error: bad address"));
    await runNewsletter(NOW, 0);
    expect(saved().state).toBe("FAILED");
    h.sendMail.mockRejectedValueOnce(new Error("Resend error: You have reached your daily email quota"));
    await runNewsletter(NOW, 0);
    expect(saved()).toEqual({ state: "QUEUED" });
    await runNewsletter(NOW, 0);
    expect(h.sendMail).toHaveBeenCalledTimes(2);
    await runNewsletter(new Date(NOW.getTime() + 31 * 60_000), 0);
    expect(h.sendMail).toHaveBeenCalledTimes(3);
  });
});

describe("the email", () => {
  it("escapes what was typed and keeps paragraphs", () => {
    const html = issueEmail({ subject: "<b>Hi</b>", body: "One\ntwo\n\n<script>x</script>", photoUrl: "https://res.cloudinary.com/n/image/upload/v1/site-updates/a.webp", button: null }, token);
    expect(html).not.toContain("<script>"); expect(html).not.toContain("<b>Hi</b>");
    expect(html).toContain("One<br>two</p>");
    expect(html).toContain("/image/upload/f_jpg,q_auto,c_limit,w_1072/v1/site-updates/a.webp");
    expect(html).not.toContain("account or a booking");
  });
});
