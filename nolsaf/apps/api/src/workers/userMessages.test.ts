import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: {
    user: { findMany: vi.fn(), findUnique: vi.fn() },
    userMessage: { updateMany: vi.fn(), findMany: vi.fn() },
    userMessageRecipient: { findMany: vi.fn(), createMany: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    notification: { createMany: vi.fn() },
    $transaction: vi.fn(),
  },
  sendSms: vi.fn(),
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../lib/sms.js", async (original) => ({ ...(await original<object>()), sendSms: h.sendSms }));
import { listNextPeople, runUserMessages } from "./userMessages.js";

const DAY = new Date("2027-01-01T09:00:00Z"), NIGHT = new Date("2027-01-01T20:00:00Z");
const message = (more = {}) => ({ id: 3, reference: "um_x", kind: "GREETING", title: "Heri", body: "Heri ya Mwaka Mpya", smsText: "Heri", inApp: true, groups: "OWNERS", region: null, activeDays: null, state: "SENDING", cursorId: 0, listedAt: null, startedAt: DAY, ...more }) as any;
const row = { id: 9, messageId: 3, userId: 7, phone: "+255712345678", stopCode: "abcdefghjk", message: message({ listedAt: DAY }) };

beforeEach(() => {
  vi.resetAllMocks();
  h.db.$transaction.mockImplementation((work: any) => work(h.db));
  h.db.userMessage.updateMany.mockResolvedValue({ count: 1 });
  h.db.userMessageRecipient.updateMany.mockResolvedValue({ count: 1 });
  h.db.userMessageRecipient.findMany.mockResolvedValue([]);
  h.db.userMessageRecipient.count.mockResolvedValue(0);
});

describe("putting people on the list", () => {
  const owner = (id: number, more = {}) => ({ id, role: "OWNER", phone: "0712345678", notificationPrefs: null, ...more });
  it("writes the list and the inbox together, and one phone once", async () => {
    h.db.user.findMany.mockResolvedValue([owner(4), owner(6)]);
    await expect(listNextPeople(message())).resolves.toBe(2);
    expect(h.db.userMessage.updateMany).toHaveBeenCalledWith({ where: { id: 3, state: "SENDING", cursorId: 0 }, data: { cursorId: 6 } });
    const rows = h.db.userMessageRecipient.createMany.mock.calls[0][0].data;
    expect(rows.map((r: any) => [r.userId, r.sms, r.reason])).toEqual([[4, "QUEUED", null], [6, "SKIPPED", "SAME_PHONE"]]);
    expect(h.db.notification.createMany.mock.calls[0][0].data).toHaveLength(2);
  });
  it("tells nobody when the message was stopped or another worker was first", async () => {
    h.db.user.findMany.mockResolvedValue([owner(4)]);
    h.db.userMessage.updateMany.mockResolvedValue({ count: 0 });
    await expect(listNextPeople(message())).resolves.toBe(0);
    expect(h.db.userMessageRecipient.createMany).not.toHaveBeenCalled();
    expect(h.db.notification.createMany).not.toHaveBeenCalled();
  });
});

describe("sending the SMS", () => {
  beforeEach(() => {
    h.db.userMessage.findMany.mockResolvedValue([message({ listedAt: DAY })]);
    h.db.userMessageRecipient.findMany.mockResolvedValue([row]);
    h.db.user.findUnique.mockResolvedValue({ role: "OWNER", notificationPrefs: null, deletedAt: null });
  });
  const last = () => h.db.userMessageRecipient.updateMany.mock.calls.at(-1)![0].data;
  it("sends a greeting as written, with nothing added", async () => {
    h.sendSms.mockResolvedValue({ success: true, provider: "africastalking", messageId: "m1" });
    await runUserMessages(DAY);
    expect(h.sendSms.mock.calls[0][1]).toBe("Heri");
  });
  it("sends an offer with the way to stop", async () => {
    h.db.userMessageRecipient.findMany.mockResolvedValue([{ ...row, message: message({ kind: "OFFER", listedAt: DAY }) }]);
    h.db.user.findUnique.mockResolvedValue({ role: "OWNER", notificationPrefs: { promotions: true }, deletedAt: null });
    h.sendSms.mockResolvedValue({ success: true, provider: "africastalking", messageId: "m1" });
    await runUserMessages(DAY);
    expect(h.sendSms.mock.calls[0][1]).toMatch(/^Heri Acha\/Stop: .+\/stop\/abcdefghjk$/);
    expect(last()).toMatchObject({ sms: "SENT", providerId: "m1" });
  });
  it("waits for the morning", async () => {
    await runUserMessages(NIGHT);
    expect(h.sendSms).not.toHaveBeenCalled();
  });
  it("respects a Stop made after the list was written", async () => {
    h.db.user.findUnique.mockResolvedValue({ role: "OWNER", notificationPrefs: { greetings: false }, deletedAt: null });
    await runUserMessages(DAY);
    expect(h.sendSms).not.toHaveBeenCalled();
    expect(last()).toMatchObject({ sms: "SKIPPED", reason: "STOPPED" });
  });
  it("does not send a row it could not claim", async () => {
    h.db.userMessageRecipient.updateMany.mockResolvedValue({ count: 0 });
    await runUserMessages(DAY);
    expect(h.sendSms).not.toHaveBeenCalled();
  });
  it("keeps the reason when the provider refuses", async () => {
    h.sendSms.mockRejectedValue(new Error("No credit"));
    await runUserMessages(DAY);
    expect(last()).toMatchObject({ sms: "FAILED", error: "No credit" });
  });
});
