import { prisma } from "@nolsaf/prisma";
import { destinationChangeAnchor, loadPayoutSafeguards } from "../../services/payouts/riskScoring.js";
import { landlordPayoutAccount, landlordPayoutGross, payable } from "./payout.js";
import { loadOwnTenancy, TenancyError } from "./tenancyService.js";

const requested = "OWNER_PAYOUT_REQUESTED";
const received = "OWNER_PAYOUT_RECEIVED";
const transferSelect = {
  sourceId: true, status: true, externalReferenceId: true, amount: true, createdAt: true,
  approvedAt: true, submittedAt: true, paidAt: true, failedAt: true, updatedAt: true,
  batch: { select: { createdAt: true, authorizedAt: true } },
} as const;

// Public milestones only. Never forward provider payloads, wallet numbers or risk flags.
export async function payoutTrail(ids: number[]) {
  const [events, transfers] = await Promise.all([
    prisma.tenancyEvent.findMany({
      where: { tenancyId: { in: ids }, type: { in: [requested, received, "PAYOUT_APPROVED"] } },
      orderBy: { id: "desc" }, select: { tenancyId: true, type: true, data: true, createdAt: true },
    }),
    prisma.disbursement.findMany({
      where: { sourceType: "TENANCY", sourceId: { in: ids }, currency: "TZS" },
      orderBy: { id: "desc" }, select: transferSelect,
    }),
  ]);
  return new Map(ids.map(id => {
    const at = (type: string) => events.find(e => e.tenancyId === id && e.type === type)?.createdAt ?? null;
    const attempts = transfers.filter(t => t.sourceId === id);
    const current = attempts.find(t => t.status !== "FAILED") ?? attempts[0];
    return [id, {
      request: events.find(e => e.tenancyId === id && e.type === requested)?.data as { accountId?: number; changedAt?: string } | undefined,
      requestedAt: at(requested), receivedAt: at(received), approvedAt: at("PAYOUT_APPROVED"),
      transfer: current ? {
        status: current.status, reference: current.externalReferenceId, amount: Number(current.amount),
        createdAt: current.createdAt, approvedAt: current.approvedAt, batchedAt: current.batch?.createdAt ?? null,
        authorizedAt: current.batch?.authorizedAt ?? null, submittedAt: current.submittedAt,
        paidAt: current.paidAt, failedAt: current.failedAt, updatedAt: current.updatedAt,
      } : null,
      previousFailures: attempts.filter(t => t !== current && t.status === "FAILED")
        .map(t => ({ reference: t.externalReferenceId, at: t.failedAt ?? t.updatedAt })),
    }] as const;
  }));
}

export async function payoutDestination(ownerId: number) {
  const account = await landlordPayoutAccount(prisma, ownerId);
  if (!account) return null;
  const anchor = await destinationChangeAnchor(account);
  const until = anchor ? anchor.getTime() + (await loadPayoutSafeguards()).recentChangeHours * 3600000 : 0;
  return {
    id: account.id as number, provider: String(account.provider), suffix: String(account.accountNumber).slice(-4),
    availableAt: until > Date.now() ? new Date(until) : null,
    changedAt: new Date(account.destinationChangedAt ?? account.createdAt).toISOString(),
  };
}

type Destination = Awaited<ReturnType<typeof payoutDestination>>;
function eligible(t: { currency: string; payoutStatus: string }) {
  return t.currency === "TZS" && payable(t) && ["READY", "REVIEW"].includes(t.payoutStatus)
    && landlordPayoutGross(t) > 0;
}

export async function ownerPayouts(ownerId: number, refs: string[]) {
  if (!refs.length) return new Map();
  const rows = await prisma.tenancy.findMany({ where: { landlordId: ownerId, publicRef: { in: refs } } });
  const [trail, account] = await Promise.all([
    payoutTrail(rows.map(t => t.id)),
    rows.some(t => eligible(t) || (t.currency === "TZS" && t.payoutStatus === "APPROVED")) ? payoutDestination(ownerId) : null,
  ]);
  return new Map(rows.map(t => {
    const state = trail.get(t.id)!;
    const { request, ...publicState } = state;
    const retry = t.payoutStatus === "APPROVED" && state.transfer?.status === "FAILED" && t.currency === "TZS" && payable(t);
    const changed = Boolean(state.requestedAt && (eligible(t) || retry) && account && (request?.accountId !== account.id || request?.changedAt !== account.changedAt));
    const canAsk = retry ? changed : eligible(t) && (!state.requestedAt || changed) && !state.transfer;
    return [t.publicRef, {
      ...publicState, changed, canAsk, account: canAsk ? account : null, currency: t.currency,
      amount: t.currency === "TZS" && !t.payoutStatus.startsWith("REFUND") ? landlordPayoutGross(t) : null,
      deduction: Number(t.payoutDeduction ?? 0), status: t.payoutStatus,
      paidAt: t.paidAt, movedAt: t.moveInConfirmedAt, releasedAt: t.payoutReleasedAt,
      sent: t.payoutStatus === "RELEASED" && t.payoutAmount != null ? Number(t.payoutAmount) : null,
    }] as const;
  }));
}

export async function ownerPayoutAction(ownerId: number, ref: string, action: "request" | "receive", input: {
  accountId?: number; changedAt?: string; reference?: string;
}) {
  const destination: Destination = action === "request" ? await payoutDestination(ownerId) : null;
  return prisma.$transaction(async tx => {
    const t = await loadOwnTenancy(tx, ref, "LANDLORD", ownerId);
    if (t.currency !== "TZS") throw new TenancyError("Only TZS payouts are supported.", 409);
    const type = action === "request" ? requested : received;
    const previous = await tx.tenancyEvent.findFirst({ where: { tenancyId: t.id, type, actorRole: "LANDLORD" }, orderBy: { id: "desc" } });
    const prior = previous?.data as { accountId?: number; changedAt?: string } | undefined;
    if (previous && (action === "receive" || (destination && destination.id === prior?.accountId && destination.changedAt === prior?.changedAt))) return false;
    let data: Record<string, string | number>;
    if (action === "request") {
      const retry = previous && t.payoutStatus === "APPROVED" && payable(t) &&
        await tx.disbursement.findFirst({ where: { sourceType: "TENANCY", sourceId: t.id, currency: "TZS", status: "FAILED" }, select: { id: true } });
      if (!eligible(t) && !retry) throw new TenancyError("This booking is not available for payout. Refresh its status.", 409);
      const account = await landlordPayoutAccount(tx, ownerId);
      if (!destination || !account || account.id !== destination.id || destination.id !== input.accountId ||
          destination.changedAt !== input.changedAt || new Date(account.destinationChangedAt ?? account.createdAt).toISOString() !== destination.changedAt) {
        throw new TenancyError("Your verified mobile money account changed. Refresh before requesting.", 409);
      }
      if (destination.availableAt) throw new TenancyError("The account security wait is still active.", 409);
      const live = await tx.disbursement.findFirst({ where: { sourceType: "TENANCY", sourceId: t.id, status: { not: "FAILED" } } });
      if (live) throw new TenancyError("This payout is already in disbursements.", 409);
      data = { accountId: destination.id, changedAt: destination.changedAt, amount: landlordPayoutGross(t), currency: "TZS" };
    } else {
      const paid = await tx.disbursement.findFirst({
        where: { sourceType: "TENANCY", sourceId: t.id, currency: "TZS", status: "PAID", externalReferenceId: input.reference },
      });
      if (!input.reference || !paid || t.payoutStatus !== "RELEASED" || !(Number(t.payoutAmount) > 0) || Number(t.payoutAmount) !== Number(paid.amount)) {
        throw new TenancyError("Only a completed transfer can be acknowledged.", 409);
      }
      data = { reference: paid.externalReferenceId, amount: Number(paid.amount), currency: "TZS" };
    }
    const lock = await tx.tenancy.updateMany({
      where: { id: t.id, landlordId: ownerId, version: t.version, status: t.status, payoutStatus: t.payoutStatus },
      data: { version: { increment: 1 } },
    });
    if (lock.count !== 1) throw new TenancyError("Booking changed. Refresh before continuing.", 409);
    await tx.tenancyEvent.create({ data: { tenancyId: t.id, actorId: ownerId, actorRole: "LANDLORD", type, data } });
    return true;
  }, { isolationLevel: "Serializable" });
}

export async function checkRequestedDestination(tenancy: { id: number; landlordId: number; currency: string }) {
  if (tenancy.currency !== "TZS") throw new TenancyError("Only TZS mobile money payouts are supported.", 409);
  const last = await prisma.tenancyEvent.findFirst({
    where: { tenancyId: tenancy.id, type: requested, actorRole: "LANDLORD" }, orderBy: { id: "desc" },
  });
  const destination = await payoutDestination(tenancy.landlordId);
  if (!destination || destination.availableAt) throw new TenancyError("A verified mobile money account outside its security wait is required.", 409);
  const snapshot = last?.data as { accountId?: number; changedAt?: string } | undefined;
  if (last && (snapshot?.accountId !== destination.id || snapshot?.changedAt !== destination.changedAt)) {
    throw new TenancyError("The payout destination changed. Ask the owner to renew the request.", 409);
  }
  return destination.id;
}
