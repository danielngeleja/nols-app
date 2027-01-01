import { beforeEach, expect, it, vi } from "vitest";

const notificationCreate = vi.hoisted(() => vi.fn(async (args?: any) => ({ id: 1, ...args?.data, createdAt: new Date() })));
vi.mock("@nolsaf/prisma", () => ({ prisma: { notification: { create: notificationCreate } } }));

import { notifyAdmins, notifyOwner } from "./notifications.js";

beforeEach(() => notificationCreate.mockClear());

it("names an amount withdrawal and explains an AzamPay 503 without undefined fields", async () => {
  await notifyAdmins("owner_payout_withdrawal_review", {
    challengeId: 8, ownerId: 67, ownerName: "Furaha Matondo", reason: "AzamPay disbursement error (503): no message",
    href: "/admin/disbursements/owner-payouts",
  });
  const saved = notificationCreate.mock.calls[0][0].data;
  expect(saved.body).toContain("Withdrawal #8 for Furaha Matondo (owner #67)");
  expect(saved.body).toContain("AzamPay returned 503 during the withdrawal handoff");
  expect(saved.body).toContain("check transfers on record before retrying");
  expect(saved.body).not.toMatch(/undefined|no message|invoice #/);
  expect(saved.meta.href).toBe("/admin/disbursements/owner-payouts");
});

it("keeps release and invoice references for the older withdrawal flow", async () => {
  await notifyAdmins("owner_payout_withdrawal_review", {
    releaseId: 12, ownerId: 67, invoiceId: 63, reason: "Account changed",
  });
  expect(notificationCreate.mock.calls[0][0].data.body).toContain("Withdrawal release #12 for owner #67, invoice #63");
});

it("uses the amount withdrawal reference in owner review and reset notices", async () => {
  await notifyOwner(67, "owner_payout_withdrawal_review", { challengeId: 8 });
  await notifyOwner(67, "owner_payout_withdrawal_reset", { challengeId: 8 });
  for (const call of notificationCreate.mock.calls) {
    expect(call[0].data.body).toContain("withdrawal request #8");
    expect(call[0].data.body).not.toContain("undefined");
  }
});
