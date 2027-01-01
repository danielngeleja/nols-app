/**
 * One owner's payout picture, shared by the admin Payouts panel and the
 * exported payout record PDF, so the screen and the paper can never disagree.
 * Reads only.
 */
import { prisma } from "@nolsaf/prisma";
import { lastStaffSignInReset, securityWait } from "./securityWait.js";
import type { Prisma } from "@prisma/client";
import { verifiedPayoutAccounts } from "./release.js";
import { destinationChangeAnchor, loadPayoutSafeguards } from "./riskScoring.js";
import { decideOwnerPayoutLane, walletNameMatchesOwner } from "./autoLane.js";
import { openRecoveryTotal } from "./recovery.js";
import { readyBalances } from "./partialWithdrawal.js";
import { accountWaitsUntil, payoutTargets, readyByAccount } from "./route.js";
import { loadOwnerPayoutControl } from "./ownerPayoutControl.js";
import { payoutAccountEnding } from "../../lib/ownerAccountActivity.js";

export type OwnerPayoutOverview = Awaited<ReturnType<typeof buildOwnerPayoutOverview>>;

/** Null when the id is not an owner. */
export async function buildOwnerPayoutOverview(id: number, now = new Date()) {
  const owner = await prisma.user.findFirst({
    where: { id, role: "OWNER" },
    select: { id: true, name: true, fullName: true, phoneChangedAt: true, emailChangedAt: true },
  });
  if (!owner) return null;
  const since30 = new Date(now.getTime() - 30 * 86_400_000);
  const since14 = new Date(now.getTime() - 14 * 86_400_000);
  const ownerPayouts = { payoutAccount: { is: { userId: id } } } satisfies Prisma.DisbursementWhereInput;

  const [signInResetAt, account, control, safeguards, otpGuard, paidCount, paid30, failed14, waiting, recoveryDue, releases, recent] = await Promise.all([
    lastStaffSignInReset(id),
    verifiedPayoutAccounts(id).then((rows) => rows[0] ?? null),
    loadOwnerPayoutControl(id),
    loadPayoutSafeguards(),
    prisma.payoutWithdrawalOtpGuard.findUnique({ where: { ownerId: id }, select: { lockedAt: true, failedAttempts: true } }),
    prisma.disbursement.count({ where: { ...ownerPayouts, status: "PAID" } }),
    prisma.disbursement.aggregate({ where: { ...ownerPayouts, status: "PAID", paidAt: { gte: since30 } }, _sum: { amount: true } }),
    prisma.disbursement.count({ where: { ...ownerPayouts, status: "FAILED", createdAt: { gte: since14 } } }),
    prisma.disbursement.findMany({
      where: { ...ownerPayouts, status: "REQUESTED", sourceType: { in: ["OWNER_WITHDRAWAL", "OWNER_INVOICE"] } },
      select: { amount: true, createdAt: true }, orderBy: { createdAt: "asc" },
    }),
    openRecoveryTotal(id),
    prisma.payoutRelease.groupBy({ by: ["status"], where: { ownerId: id, status: { in: ["LOCKED", "HELD", "AVAILABLE"] } }, _count: { _all: true } }),
    prisma.disbursement.findMany({
      where: { ...ownerPayouts, sourceType: { in: ["OWNER_WITHDRAWAL", "OWNER_INVOICE"] } },
      select: { externalReferenceId: true, amount: true, status: true, releaseLane: true, approvedById: true, createdAt: true, paidAt: true, securityReviewReason: true },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
  ]);

  const balances = await readyBalances(id, now), ready = balances.reduce((sum, row) => sum + row.remaining, 0);
  const hours = safeguards.recentChangeHours * 3_600_000;
  const anchor = account ? await destinationChangeAnchor(account) : null;
  const walletWaitUntil = anchor && anchor.getTime() + hours > now.getTime() ? new Date(anchor.getTime() + hours) : null;
  const wait = securityWait({ ...owner, signInResetAt }, safeguards.recentChangeHours, now);
  const contactWaitUntil = wait?.why === "CONTACT" ? wait.until : null;
  const signInResetWaitUntil = wait?.why === "SIGN_IN_RESET" ? wait.until : null;

  // Accounts agreed for a sponsored event, each with what is ready for it.
  const targets = await payoutTargets(id, account, now), readyAt = await readyByAccount(balances, targets);
  const amountAt = (accountId: number) => Math.round((readyAt.get(accountId) ?? []).reduce((sum, row) => sum + row.remaining, 0) * 100) / 100;
  const titles = targets.routes.size ? await prisma.property.findMany({ where: { id: { in: [...targets.routes.keys()] } }, select: { id: true, title: true } }) : [];
  const eventAccounts = await Promise.all([...targets.routes.values()].map(async (route) => ({
    provider: route.account.provider, ending: payoutAccountEnding(route.account.accountNumber), holderName: route.account.accountName,
    property: titles.find((p) => p.id === route.propertyId)?.title ?? null, event: route.event, sponsor: route.sponsor, until: route.until,
    ready: amountAt(route.account.id), resting: route.fallback, waitUntil: await accountWaitsUntil(route.account, now),
  })));

  // The route a withdrawal of today's ready balance would take, with the same
  // rules the real handoff uses (including an open refund recovery).
  let nextRoute: { lane: "AUTO" | "MANUAL"; reason: string | null; amount: number } | null = null;
  const next = account && (!targets.routes.size || readyAt.has(account.id)) ? account : [...targets.routes.values()].find((r) => readyAt.has(r.account.id))?.account ?? account;
  if (next && ready > 0) {
    const amount = targets.routes.size ? amountAt(next.id) : ready;
    const decision = await decideOwnerPayoutLane({ ownerId: id, invoiceId: 0, amount, account: next, now });
    nextRoute = decision.lane === "AUTO" && recoveryDue > 0
      ? { lane: "MANUAL", reason: "A recovery from an earlier refund is still open", amount }
      : { ...decision, amount };
  }
  const count = (status: string) => releases.find((r) => r.status === status)?._count._all ?? 0;

  return {
    owner: { name: owner.fullName || owner.name || null },
    money: {
      firstPayoutDone: paidCount > 0,
      paidCount,
      paidLast30Days: Number(paid30._sum.amount ?? 0),
      readyToWithdraw: Math.round(ready * 100) / 100,
      unlockingCount: count("LOCKED"),
      onHoldCount: count("HELD"),
      readyCount: count("AVAILABLE"),
      waitingApproval: {
        count: waiting.length,
        total: waiting.reduce((sum, row) => sum + Number(row.amount), 0),
        oldestAt: waiting[0]?.createdAt ?? null,
      },
      recoveryDue,
    },
    nextRoute,
    eventAccounts,
    safety: {
      wallet: account ? {
        provider: account.provider,
        ending: payoutAccountEnding(account.accountNumber),
        holderName: account.accountName ?? null,
        nameMatchesOwner: walletNameMatchesOwner(account.accountName, [owner.fullName, owner.name]),
      } : null,
      walletWaitUntil,
      contactWaitUntil,
      signInResetWaitUntil,
      codeLocked: Boolean(otpGuard?.lockedAt) || (otpGuard?.failedAttempts ?? 0) >= 3,
      wrongCodes: otpGuard?.failedAttempts ?? 0,
      failedLast14Days: failed14,
    },
    controls: {
      available: control.available,
      hold: control.hold ? { at: control.hold.at, reason: control.hold.reason } : null,
      alwaysReview: control.alwaysReview ? { reason: control.alwaysReview.reason } : null,
    },
    recent: recent.map((row) => ({
      reference: row.externalReferenceId,
      amount: Number(row.amount),
      status: row.status,
      route: row.releaseLane === "AUTO" ? "AUTO" as const : "MANUAL" as const,
      approvedAutomatically: row.releaseLane === "AUTO" && row.approvedById == null,
      createdAt: row.createdAt,
      paidAt: row.paidAt,
      note: row.securityReviewReason ?? null,
    })),
  };
}
