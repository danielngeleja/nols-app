import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ find: vi.fn(), notifyOwner: vi.fn(async () => {}), sendMail: vi.fn(async () => ({ success: true })) }));
vi.mock("@nolsaf/prisma", () => ({ prisma: { payoutWithdrawalChallenge: { findUnique: m.find } } }));
vi.mock("../../lib/notifications.js", () => ({ notifyOwner: m.notifyOwner }));
vi.mock("../../lib/mailer.js", () => ({ sendMail: m.sendMail }));
import { notifyOwnerWithdrawalPaid } from "./ownerWithdrawalPaid.js";

const transfer: any = { sourceType: "OWNER_WITHDRAWAL", sourceId: 3, amount: "80000.00", paidAt: new Date("2026-12-27T09:26:00Z") };
const row = (user: object) => ({ userId: 44, destinationMasked: "vodacom ***846", user: { name: "Neema <b>", fullName: null, email: "o@example.com", ...user } });
beforeEach(() => { vi.clearAllMocks(); });

describe("owner withdrawal paid message", () => {
  it("tells the owner in the app and by email, with only the masked account", async () => {
    m.find.mockResolvedValue(row({}));
    await notifyOwnerWithdrawalPaid(transfer);
    expect(m.notifyOwner).toHaveBeenCalledWith(44, "owner_payout_withdrawal_paid", expect.objectContaining({ amountText: "TZS 80,000", destination: "M-Pesa ***846", paidAt: expect.stringMatching(/27 Dec 2026.*12:26 EAT/) }));
    const [to, subject, html] = m.sendMail.mock.calls[0] as unknown as string[];
    expect([to, subject]).toEqual(["o@example.com", "TZS 80,000 sent to your account"]);
    expect(html).toContain("Neema &lt;b&gt;");
    expect(html).toMatch(/href="https?:[^"]+\/owner\/payouts\/history"/);
  });
  it("still leaves the notice when there is no email", async () => {
    m.find.mockResolvedValue(row({ email: null }));
    await notifyOwnerWithdrawalPaid(transfer);
    expect(m.notifyOwner).toHaveBeenCalledTimes(1);
    expect(m.sendMail).not.toHaveBeenCalled();
  });
  it("leaves other payouts alone", async () => {
    await notifyOwnerWithdrawalPaid({ ...transfer, sourceType: "OWNER_INVOICE" });
    expect(m.find).not.toHaveBeenCalled();
  });
});
