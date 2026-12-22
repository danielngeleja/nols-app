import { callbackTrace } from "../lib/security/callbackEvidence.js";
import { Router, type RequestHandler } from "express";
import { typedPrisma as prisma } from "@nolsaf/prisma";

import { ingestProviderEvent } from "../services/payments/inbox.js";
import { AzamPayOwnerCollectionAdapter } from "../services/payments/providers/azampayOwner.js";
import { buildMasterPaymentReceiptNumber, getMasterFolioTotals, masterFolioStatusFromBalance, refreshMasterFolioStatus } from "../lib/nrmsMasterFolio.js";
import { fiscaliseSettlement } from "../lib/nrmsFiscal.js";
import { afterAgentFolioPayment } from "../lib/nrmsAgentSettlement.js";

const router = Router();

async function projectSettledPayment(intentId: number) {
  const intent = await prisma.paymentIntent.findUnique({
    where: { id: intentId },
    select: {
      id: true, sourceType: true, sourceId: true, amount: true, currency: true,
      reference: true, settledAt: true, createdAt: true, propertyId: true,
      attempts: { orderBy: { startedAt: "desc" }, take: 1, select: { channel: true, providerRef: true } },
    },
  });
  if (!intent) return;

  if (intent.sourceType === "NRMS_GUEST_PAYMENT_REQUEST") {
    await prisma.$transaction(async (tx) => {
      const request = await tx.nrmsGuestPaymentRequest.findUnique({ where: { id: intent.sourceId }, select: { id: true, reservationId: true, status: true } });
      if (!request || request.status === "SETTLED") return;
      const changed = await tx.nrmsGuestPaymentRequest.updateMany({ where: { id: request.id, status: { in: ["PENDING", "PROCESSING"] } }, data: { status: "SETTLED", settledAt: intent.settledAt ?? new Date() } });
      if (!changed.count) return;
      await tx.reservation.update({ where: { id: request.reservationId }, data: { amountPaid: { increment: intent.amount } } });
      // Never resurrect a reservation that was cancelled/expired while the
      // provider outcome was unresolved. That money remains settled evidence
      // for staff reconciliation, but only a still-held room is confirmed.
      await tx.reservation.updateMany({ where: { id: request.reservationId, status: "HELD" }, data: { status: "CONFIRMED", holdExpiresAt: null } });
      await tx.reservationEvent.create({ data: { reservationId: request.reservationId, type: "PAYMENT_RECEIVED", data: { paymentIntentId: intent.id, paymentReference: intent.reference, source: "PROVIDER_WEBHOOK" } } });
    });
    return;
  }

  if (intent.sourceType !== "NRMS_MASTER_FOLIO") return;
  const recorded = await prisma.$transaction(async (tx) => {
    const folio = await tx.nrmsMasterFolio.findUnique({
      where: { id: intent.sourceId },
      select: { id: true, propertyId: true, currency: true },
    });
    if (!folio || folio.propertyId !== intent.propertyId || folio.currency !== intent.currency) return null;
    const idempotencyKey = `payment-intent:${intent.id}`;
    const duplicate = await tx.nrmsMasterFolioPayment.findUnique({
      where: { masterFolioId_idempotencyKey: { masterFolioId: folio.id, idempotencyKey } },
    });
    // A replayed webhook finds the payment already recorded and stops here,
    // so the follow-up below (voucher, notice, audit) cannot run twice.
    if (duplicate) return null;
    // Derived from the ledger, not the stored label, which is only refreshed
    // when money moves and can lag behind charges added since.
    const statusBefore = masterFolioStatusFromBalance((await getMasterFolioTotals(tx, folio.id)).balance);
    const attempt = intent.attempts[0];
    const payment = await tx.nrmsMasterFolioPayment.create({
      data: {
        masterFolioId: folio.id,
        amount: intent.amount,
        currency: intent.currency,
        method: attempt?.channel === "MNO" ? "MOBILE_MONEY" : attempt?.channel === "BANK" ? "BANK" : "CARD",
        reference: attempt?.providerRef ?? intent.reference,
        idempotencyKey,
        receiptNumber: buildMasterPaymentReceiptNumber(folio.id),
        note: `AzamPay payment ${intent.reference}`,
        recordedById: null,
      },
    });
    await fiscaliseSettlement(tx, {
      propertyId: folio.propertyId,
      sourceType: "MASTER_FOLIO_PAYMENT",
      sourceId: payment.id,
      saleOccurredAt: intent.settledAt ?? new Date(),
      currency: intent.currency,
      grossAmount: Number(intent.amount),
    });
    const after = await refreshMasterFolioStatus(tx, folio.id);
    await tx.nrmsMasterFolioPaymentLink.updateMany({
      where: {
        masterFolioId: folio.id,
        status: { in: ["ACTIVE", "PROCESSING", "EXPIRED", "STALE"] },
        createdAt: { lte: intent.createdAt },
        expiresAt: { gte: intent.createdAt },
      },
      data: { status: "PAID", paidAt: intent.settledAt ?? new Date() },
    });
    return {
      masterFolioId: folio.id,
      paymentId: payment.id,
      receiptNumber: payment.receiptNumber,
      amount: Number(intent.amount),
      statusBefore,
      statusAfter: after.status,
    };
  });
  // Outside the transaction: email and notices must never hold or roll back
  // the recorded money. A no-op for group-block accounts.
  if (recorded) await afterAgentFolioPayment({ ...recorded, source: "ONLINE" });
}

router.post("/:connectionId", (async (req, res) => {
  const connectionId = Number(req.params.connectionId);
  if (!Number.isInteger(connectionId) || connectionId <= 0) return res.status(404).json({ received: false });
  const connection = await prisma.providerConnection.findUnique({ where: { id: connectionId }, select: { provider: true, environment: true, capabilities: true } });
  if (!connection || connection.provider !== "AZAMPAY" || !["SANDBOX", "STAGING", "PRODUCTION"].includes(connection.environment)) return res.status(404).json({ received: false });
  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : typeof req.body === "string" ? req.body : "";
  const headers = Object.fromEntries(Object.entries(req.headers).map(([key, value]) => [key.toLowerCase(), Array.isArray(value) ? value[0] : value]));
  const adapter = new AzamPayOwnerCollectionAdapter({ environment: connection.environment as "SANDBOX" | "STAGING" | "PRODUCTION", capabilities: connection.capabilities });
  const verified = await adapter.verifyAndNormalizeWebhook({ rawBody, headers, sourceIp: req.ip });
  const trace = callbackTrace(req, "Owner collections");
  if (!verified.ok) {
    const configured = Boolean(process.env.AZAMPAY_OWNER_WEBHOOK_SECRET);
    const supplied = headers[(process.env.AZAMPAY_OWNER_WEBHOOK_SIGNATURE_HEADER || "x-azampay-signature").toLowerCase()];
    if (verified.code === "invalid_signature") {
      trace.signature = !configured ? "Not checked" : supplied ? "Invalid" : "Missing";
      if (!configured) trace.flag("Integration error", "Owner signing secret is not configured");
      else trace.flag("Authentication failed", supplied ? "Invalid owner callback signature" : "Missing owner callback signature");
    } else {
      trace.signature = "Verified";
      trace.authentication = "Signature verified";
      trace.flag("Invalid payload", verified.message);
    }
    return res.status(401).json({ received: false });
  }
  trace.references(verified.event.providerEventId, verified.event.providerRef);
  trace.signature = "Verified";
  trace.authentication = "Signature verified";
  const result = await ingestProviderEvent(prisma, connectionId, verified.event);
  if (!result.ok) {
    trace.flag("Processing error", "Owner payment event rejected after verification");
    trace.impact = "Unknown. Check owner payment events.";
    return res.status(401).json({ received: false });
  }
  if (result.state === "REVIEW" || result.state === "UNMATCHED" || result.state === "WRONG_MERCHANT") {
    trace.link("inbox", result.inboxId);
    trace.impact = "Provider event saved for review. Verify settlement separately.";
    trace.flag("Reconciliation needed", {
      REVIEW: "Owner payment requires review. Check the provider inbox for details.",
      UNMATCHED: "Owner payment has no matching intent",
      WRONG_MERCHANT: "Merchant does not match the owner payment",
    }[result.state]);
  }
  // Projection is idempotent, so replaying an already-processed success also
  // repairs a prior write-back failure instead of leaving paid money stranded.
  if (result.state === "PROCESSED" && result.intentStatus === "SUCCEEDED") await projectSettledPayment(result.intentId);
  // Valid events are acknowledged even when parked for review, preventing a
  // provider retry storm while preserving the operator evidence.
  res.status(202).json({ received: true });
}) as RequestHandler);

export default router;
