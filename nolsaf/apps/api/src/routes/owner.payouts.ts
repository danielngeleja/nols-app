/**
 * Owner Payouts — view own payout accounts and disbursement history
 *
 * Per docs/AZAMPAY_DISBURSEMENT_DEV_GUIDE.md "Recommended NoLSAF code
 * structure": owner.payouts.ts is "request + view partner payout". The
 * owner can register a payout destination and request a disbursement for
 * their own eligible, already-approved invoices — admin approval and the
 * actual AzamPay submission remain a separate, deliberate step
 * (see admin.disbursements.ts), matching how Sales Partner payouts work.
 *
 * Payout destinations are added through the verified two-step account route;
 * this router only lists destinations and handles payout requests.
 */

import { Router, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { type AuthedRequest, blockImpersonated, requireAuth, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { limitOwnerPayoutRead } from "../middleware/rateLimit.js";
import { requestDisbursement, PayoutStateError } from "../services/payouts/ledger.js";
import { PayoutIneligibleError } from "../services/payouts/eligibility.js";
import { ownerPayoutStage, payoutReleaseEnabled, verifiedPayoutAccounts } from "../services/payouts/release.js";
import { accountWaitsUntil, type PayoutTargets, payoutTargets } from "../services/payouts/route.js";
import { confirmWithdrawal, maskDestination, WithdrawalError } from "../services/payouts/withdrawal.js";
import { confirmAmountWithdrawal, startAmountWithdrawal } from "../services/payouts/partialWithdrawal.js";
import { OwnerWithdrawalLimitError, ownerWithdrawalAllowance } from "../services/payouts/ownerWithdrawalLimit.js";
import { openRecoveryTotal } from "../services/payouts/recovery.js";
import { recentOwnerWithdrawals } from "../services/payouts/ownerWithdrawalView.js";
import { destinationChangeAnchor, loadPayoutSafeguards } from "../services/payouts/riskScoring.js";
import { customerBookingReference, ownerInvoiceReference } from "../lib/customerBookingReference.js";
import { payoutAccountRef } from "../lib/salesReference.js";
import { requireOwnerStrongSession } from "../lib/ownerMfaPolicy.js";

/**
 * What an owner may see of a transfer. Risk flags, the security review reason
 * and the raw provider messages stay with finance.
 */
const ownerDisbursementSelect = {
  id: true, externalReferenceId: true, sourceType: true, sourceId: true, amount: true, currency: true, status: true,
  approvedAt: true, submittedAt: true, paidAt: true, failedAt: true, remarks: true, createdAt: true,
} as const;

/** Money that has not finished moving. All of it is loaded, however old, so the totals are never short. */
const OPEN_RELEASES = ["LOCKED", "HELD", "AVAILABLE", "WITHDRAWING"];
const MAX_OPEN_RELEASES = 2000;
const MAX_FINISHED_RELEASES = 200;

export const router = Router();
router.use(requireAuth as RequestHandler, requireRole("OWNER") as RequestHandler, blockImpersonated as RequestHandler);

const requestSchema = z
  .object({
    invoiceId: z.coerce.number().int().positive(),
    payoutAccountId: z.coerce.number().int().positive(),
    remarks: z.string().trim().max(300).optional(),
  })
  .strict();

/** GET /owner/payouts/accounts — list this owner's payout destinations. */
router.get(
  "/accounts",
  limitOwnerPayoutRead,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const accounts = await prisma.payoutAccount.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
    });
    const { recentChangeHours } = await loadPayoutSafeguards();
    // When the active destination can first receive payouts. Null when it can
    // now, including an owner's first account, which never waits.
    const active = accounts.find((a) => a.isActive && a.isVerified && a.isDefault) ?? accounts.find((a) => a.isActive && a.isVerified);
    const anchor = active ? await destinationChangeAnchor(active) : null;
    // Accounts agreed for a sponsored event. They cannot be removed while their place is paid there.
    const targets = await payoutTargets(req.user!.id, null), eventAccounts = [...new Set([...targets.routes.values()].map((r) => r.account.id))];
    const homes = eventAccounts.length ? await prisma.property.findMany({ where: { id: { in: [...targets.routes.keys()] } }, select: { id: true, title: true } }) : [];
    const usableFrom = anchor ? new Date(anchor.getTime() + recentChangeHours * 60 * 60 * 1000) : null;
    res.json({
      ok: true,
      accounts,
      events: eventAccounts.map((id) => ({ id, places: [...targets.routes.values()].filter((r) => r.account.id === id).map((r) => ({ title: homes.find((h) => h.id === r.propertyId)?.title || "Your place", event: r.event, until: r.until })) })),
      securityWaitingHours: recentChangeHours,
      activeUsableFrom: usableFrom && usableFrom.getTime() > Date.now() ? usableFrom.toISOString() : null,
    });
  })
);

/** Legacy write path cannot bypass name lookup, owner confirmation, or alerts. */
router.post(
  "/accounts",
  limitOwnerPayoutRead,
  (_req, res) => {
    res.status(410).json({
      ok: false,
      code: "PAYOUT_VERIFICATION_REQUIRED",
      error: "Verify the payout destination, confirm the account holder, then save it through /api/account/payouts.",
    });
  }
);

/** GET /owner/payouts — this owner's disbursement history. */
router.get(
  "/",
  limitOwnerPayoutRead,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const disbursements = await prisma.disbursement.findMany({
      where: { payoutAccount: { userId: req.user!.id } },
      select: { ...ownerDisbursementSelect, payoutAccount: { select: { provider: true, accountNumber: true, accountName: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json({ ok: true, disbursements });
  })
);

/** A WebAuthn assertion over the withdrawal's own challenge. */
const passkeyAssertionSchema = z.object({
  id: z.string().max(1024),
  rawId: z.string().max(1024),
  type: z.literal("public-key"),
  response: z.object({
    authenticatorData: z.string().max(4096),
    clientDataJSON: z.string().max(4096),
    signature: z.string().max(4096),
    userHandle: z.string().max(1024).nullable().optional(),
  }),
  clientExtensionResults: z.record(z.string(), z.unknown()).optional(),
  authenticatorAttachment: z.string().max(40).nullable().optional(),
});

/** Exactly one proof: the 6-digit code, or a passkey signature. */
const confirmWithdrawalSchema = z
  .object({
    challengeRef: z.string().trim().min(10).max(40),
    code: z.string().trim().regex(/^\d{6}$/).optional(),
    passkey: passkeyAssertionSchema.optional(),
  })
  .strict()
  .refine((body) => Boolean(body.code) !== Boolean(body.passkey));
const startWithdrawalSchema = z.object({ amount: z.number().int().positive(), balance: z.string().max(80).optional() }).strict();

function sendWithdrawalError(res: Response, err: unknown): boolean {
  if (err instanceof OwnerWithdrawalLimitError) {
    res.status(err.code === "LIMIT_UNAVAILABLE" ? 503 : 409).json({ ok: false, code: err.code, error: err.message, remainingToday: err.remaining });
    return true;
  }
  if (!(err instanceof WithdrawalError)) return false;
  res.status(err.httpStatus).json({ ok: false, code: err.code, error: err.message, ...err.extra });
  return true;
}

/**
 * POST /owner/payouts/withdraw/challenge — the owner tapped Withdraw.
 * Sends a code bound to the chosen cash amount, exact booking portions and
 * live destination. The code itself is never returned.
 */
router.post(
  "/withdraw/challenge",
  requireOwnerStrongSession,
  limitOwnerPayoutRead,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const body = startWithdrawalSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ ok: false, code: "INVALID_AMOUNT", error: "Enter a whole TZS withdrawal amount greater than zero." });
      return;
    }
    try {
      res.json({ ok: true, ...(await startAmountWithdrawal(req.user!.id, body.data.amount, new Date(), body.data.balance)) });
    } catch (err) {
      if (!sendWithdrawalError(res, err)) throw err;
    }
  })
);

/** POST /owner/payouts/withdraw/confirm — the owner entered the code. */
router.post(
  "/withdraw/confirm",
  requireOwnerStrongSession,
  limitOwnerPayoutRead,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const body = confirmWithdrawalSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ ok: false, code: "INVALID_CODE", error: "Enter the 6-digit code, or confirm with your passkey." });
      return;
    }
    try {
      const pending = await prisma.payoutWithdrawalChallenge.findUnique({
        where: { reference: body.data.challengeRef }, select: { planVersion: true },
      });
      if (pending?.planVersion === 1 && !body.data.code) {
        res.status(400).json({ ok: false, code: "INVALID_CODE", error: "Enter the 6-digit code." });
        return;
      }
      const confirmed = pending?.planVersion === 1
        ? await confirmWithdrawal(req.user!.id, body.data.challengeRef, body.data.code!)
        : await confirmAmountWithdrawal(
          req.user!.id,
          body.data.challengeRef,
          body.data.passkey ? { passkey: body.data.passkey } : body.data.code!,
        );
      res.json({ ok: true, ...confirmed });
    } catch (err) {
      if (!sendWithdrawalError(res, err)) throw err;
    }
  })
);

/** Every account money goes to now, the usual one first, with the places and the event behind the others. */
async function balancesOf(targets: PayoutTargets, ready: Map<number, number>) {
  const routes = [...targets.routes.values()], now = new Date();
  const titles = new Map<number, string>((routes.length ? await prisma.property.findMany({ where: { id: { in: routes.map((r) => r.propertyId) } }, select: { id: true, title: true } }) : []).map((p) => [p.id, p.title || "Your place"]));
  const accounts = [...new Map([...(targets.usual ? [targets.usual] : []), ...routes.map((r) => r.account)].map((a) => [a.id, a])).values()];
  return Promise.all(accounts.map(async (account) => {
    const mine = routes.filter((r) => r.account.id === account.id), usual = account.id === targets.usual?.id;
    return {
      key: payoutAccountRef(account.id), kind: usual ? "USUAL" as const : "EVENT" as const, ready: Math.round((ready.get(account.id) ?? 0) * 100) / 100,
      destination: maskDestination(account.provider, account.accountNumber), holder: account.accountName, waitsUntil: (await accountWaitsUntil(account, now))?.toISOString() ?? null,
      places: mine.map((r) => ({ title: titles.get(r.propertyId) ?? "Your place", event: r.event, sponsor: r.sponsor, until: r.until, resting: r.fallback && Boolean(targets.usual) })),
    };
  }));
}

/**
 * GET /owner/payouts/releases — the date lock on this owner's payouts:
 * what is unlocking (with the unlock time), available, on hold (with the
 * reason) or already released. Read only. Empty while the feature is off,
 * so the page works before migration 20261007090000 is applied.
 */
router.get(
  "/releases",
  limitOwnerPayoutRead,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    if (!payoutReleaseEnabled()) {
      res.json({ ok: true, enabled: false, releases: [] });
      return;
    }
    // A missing limit pauses withdrawing (nothing can be taken out), but the
    // owner still sees every shilling that is theirs.
    let dailyAllowance: { limit: number; used: number; remaining: number; end: Date | null } = { limit: 0, used: 0, remaining: 0, end: null };
    let withdrawalsPaused: string | null = null;
    try {
      dailyAllowance = await ownerWithdrawalAllowance(req.user!.id, new Date());
    } catch (error) {
      if (!(error instanceof OwnerWithdrawalLimitError)) throw error;
      withdrawalsPaused = error.message;
    }
    const include = {
      booking: { select: { checkIn: true, checkOut: true, guestName: true, propertyId: true, property: { select: { title: true } } } },
      withdrawalJobs: { orderBy: { id: "desc" as const }, take: 1, select: { status: true } },
    };
    const [open, finished] = await Promise.all([
      prisma.payoutRelease.findMany({
        where: { ownerId: req.user!.id, status: { in: OPEN_RELEASES } },
        orderBy: { releaseAt: "desc" }, take: MAX_OPEN_RELEASES, include,
      }),
      prisma.payoutRelease.findMany({
        where: { ownerId: req.user!.id, status: { notIn: OPEN_RELEASES } },
        orderBy: { releaseAt: "desc" }, take: MAX_FINISHED_RELEASES, include,
      }),
    ]);
    const rows = [...open, ...finished].sort((a, b) => b.releaseAt.getTime() - a.releaseAt.getTime());
    const claims = await prisma.invoice.findMany({
      where: { id: { in: rows.map((r) => r.sourceId) }, ownerId: req.user!.id },
      select: { id: true, netPayable: true, status: true, paidAt: true },
    });
    const claimById = new Map<number, (typeof claims)[number]>(claims.map((c) => [c.id, c]));
    const recovered = await prisma.ownerPayoutRecoveryApplication.groupBy({
      by: ["invoiceId"],
      where: { invoiceId: { in: rows.map((r) => r.sourceId) } },
      _sum: { amount: true },
    });
    const recoveredByClaim = new Map(recovered.map((r) => [r.invoiceId, Number(r._sum.amount ?? 0)]));
    const allocations = await prisma.payoutWithdrawalAllocation.findMany({
      where: { releaseId: { in: rows.map((r) => r.id) }, cancelledAt: null },
      select: { releaseId: true, grossAmount: true, recoveryDeduction: true, challengeId: true },
    });
    const transfers = await prisma.disbursement.findMany({
      where: { sourceType: "OWNER_WITHDRAWAL", sourceId: { in: [...new Set(allocations.map((a) => a.challengeId))] } },
      select: { sourceId: true, status: true, paidAt: true },
    });
    const transferByChallenge = new Map<number, (typeof transfers)[number]>(transfers.map((row) => [row.sourceId, row]));
    const allocationsByRelease = new Map<number, typeof allocations>();
    for (const allocation of allocations) allocationsByRelease.set(allocation.releaseId, [
      ...(allocationsByRelease.get(allocation.releaseId) ?? []), allocation,
    ]);

    const targets = await payoutTargets(req.user!.id, (await verifiedPayoutAccounts(req.user!.id))[0]);
    // What a place's payouts are ready for: a release still to be paid goes to the account the place has today.
    const readyFor = new Map<number, number>();
    const readyOf = (r: (typeof rows)[number]) => r.status !== "AVAILABLE" ? 0 : Math.max(0, Math.round((Number(claimById.get(r.sourceId)?.netPayable ?? 0) - (allocationsByRelease.get(r.id) ?? []).reduce((sum, part) => sum + Number(part.grossAmount), 0)) * 100) / 100);
    for (const r of rows) { const to = targets.of(r.booking.propertyId); if (to) readyFor.set(to.id, (readyFor.get(to.id) ?? 0) + readyOf(r)); }

    res.json({
      ok: true,
      enabled: true,
      // One balance an account. More than one only while a place hosts a sponsored event.
      balances: await balancesOf(targets, readyFor),
      // Still owed from earlier refunds or chargebacks; taken from the next withdrawal.
      recoveryDue: await openRecoveryTotal(req.user!.id),
      dailyLimit: dailyAllowance.limit,
      dailyUsed: dailyAllowance.used,
      dailyRemaining: dailyAllowance.remaining,
      dailyResetAt: dailyAllowance.end,
      withdrawalsPaused,
      // Each confirmed withdrawal as one tracked item (Requested, Checked, Sending, Paid or Returned).
      withdrawals: await recentOwnerWithdrawals(req.user!.id),
      releases: rows.map((r) => {
        const claim = claimById.get(r.sourceId);
        const portions = allocationsByRelease.get(r.id) ?? [];
        const claimTotal = Number(claim?.netPayable ?? 0);
        const reservedGross = portions.reduce((sum, part) => sum + Number(part.grossAmount), 0);
        const remaining = Math.max(0, Math.round((claimTotal - reservedGross) * 100) / 100);
        const paidPortions = portions.filter((part) => transferByChallenge.get(part.challengeId)?.status === "PAID");
        const paidAmount = paidPortions.reduce((sum, part) => sum + Number(part.grossAmount) - Number(part.recoveryDeduction), 0);
        const inProgressAmount = portions.filter((part) => transferByChallenge.get(part.challengeId)?.status !== "PAID")
          .reduce((sum, part) => sum + Number(part.grossAmount) - Number(part.recoveryDeduction), 0);
        const paidAt = paidPortions.map((part) => transferByChallenge.get(part.challengeId)?.paidAt)
          .filter((date): date is Date => !!date).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
        const baseStage = ownerPayoutStage({ status: r.status, lane: r.lane, holdReason: r.holdReason, claimStatus: claim?.status ?? null, handoffStatus: r.withdrawalJobs[0]?.status ?? null });
        const stage = portions.length && r.status === "AVAILABLE"
          ? remaining > 0 ? "READY" : inProgressAmount > 0 ? "UNDER_REVIEW" : "PAID"
          : baseStage;
        return {
          bookingReference: customerBookingReference(r.bookingId),
          invoiceReference: ownerInvoiceReference(r.sourceId),
          propertyTitle: r.booking.property?.title ?? null,
          balance: OPEN_RELEASES.includes(r.status) ? (() => { const to = targets.of(r.booking.propertyId); return to ? payoutAccountRef(to.id) : null; })() : null,
          guestName: r.booking.guestName ?? null,
          checkIn: r.booking.checkIn,
          checkOut: r.booking.checkOut,
          amount: portions.length ? (stage === "READY" ? remaining : stage === "PAID" ? paidAmount : inProgressAmount) : claim?.netPayable ?? null,
          originalAmount: claim?.netPayable ?? null,
          readyAmount: r.status === "AVAILABLE" ? remaining : 0,
          inProgressAmount,
          paidAmount: portions.length ? paidAmount : baseStage === "PAID" ? claimTotal : 0,
          recoveryDeducted: recoveredByClaim.get(r.sourceId) ?? 0,
          currency: "TZS",
          status: r.status,
          stage,
          rule: r.rule,
          releaseAt: r.releaseAt,
          availableAt: r.availableAt,
          reason: r.status === "WITHDRAWING" && (r.withdrawalJobs[0]?.status === "REVIEW_REQUIRED" || !r.withdrawalJobs[0])
            ? "Our payments team is checking this request" : r.holdReason,
          releasedAt: r.releasedAt,
          paidAt: paidAt ?? claim?.paidAt ?? null,
        };
      }),
    });
  })
);

/**
 * POST /owner/payouts/request — request a disbursement for one of this
 * owner's own already-APPROVED invoices. Creates a REQUESTED Disbursement;
 * an admin still has to approve and submit it (see admin.disbursements.ts).
 */
router.post(
  "/request",
  requireOwnerStrongSession,
  limitOwnerPayoutRead,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    if (payoutReleaseEnabled()) {
      return res.status(409).json({ error: "Use the verified owner withdrawal flow for ready booking payouts." });
    }
    const body = requestSchema.parse(req.body);

    const invoice = await prisma.invoice.findUnique({ where: { id: body.invoiceId }, select: { ownerId: true } });
    if (!invoice || invoice.ownerId !== req.user!.id) {
      return res.status(404).json({ error: "Invoice not found" });
    }
    const account = await prisma.payoutAccount.findUnique({ where: { id: body.payoutAccountId } });
    if (!account || account.userId !== req.user!.id) {
      return res.status(404).json({ error: "Payout account not found" });
    }

    try {
      const disbursement = await requestDisbursement({
        sourceType: "OWNER_INVOICE",
        sourceId: body.invoiceId,
        payoutAccountId: body.payoutAccountId,
        requestedById: req.user!.id,
        remarks: body.remarks,
      });
      return res.status(201).json({
        ok: true,
        disbursement: await prisma.disbursement.findUnique({ where: { id: disbursement.id }, select: ownerDisbursementSelect }),
      });
    } catch (err) {
      if (err instanceof PayoutIneligibleError || err instanceof PayoutStateError) {
        return res.status(409).json({ error: err.message });
      }
      throw err;
    }
  })
);

export default router;
