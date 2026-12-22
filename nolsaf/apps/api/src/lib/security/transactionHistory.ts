import { prisma } from "@nolsaf/prisma";

type Target = { kind: "payment" | "disbursement" | "inbox"; id: number };

export function incidentRecord(incident: { ruleKey: string; evidence: unknown }): Target | null {
  if (incident.ruleKey !== "R9") return null;
  const summary = (incident.evidence as { summary?: { linkedRecord?: Target; record?: string } } | null)?.summary;
  const link = summary?.linkedRecord;
  if (link) return ["payment", "disbursement", "inbox"].includes(link.kind) && Number.isSafeInteger(link.id) && link.id > 0 && link.id <= 2147483647 ? link : null;
  // Only previous server-generated labels. Never infer identity from a callback's reference or IP.
  const match = /^(Payment event|Disbursement|Inbox) #([1-9]\d{0,9})$/.exec(summary?.record ?? "");
  if (!match || Number(match[2]) > 2147483647) return null;
  return { kind: match[1] === "Inbox" ? "inbox" : match[1] === "Disbursement" ? "disbursement" : "payment", id: Number(match[2]) };
}

const money = (amount: unknown, currency: string) => amount == null ? "" : currency + " " + Number(amount).toLocaleString("en-US", { maximumFractionDigits: 2 });
const reference = (value?: string | null) => value && value.length > 4 ? "••••" + value.slice(-4) : "";
const parts = (...items: (string | null | undefined)[]) => items.filter(Boolean).join(" · ");

export async function transactionHistory(target: Target, observed: Date) {
  const { id, kind } = target;
  const entries: { at: Date; title: string; detail: string; focus: boolean }[] = [];
  function add(at: Date | null, title: string, detail = "", focus = false) {
    if (at) entries.push({ at, title, detail, focus });
  }
  function result(title: string, status: string, amount: string, context: string) {
    add(observed, "Security incident observed", "Latest recorded callback finding", true);
    return { kind, id, title, status, amount, context, entries: entries.sort((a,b) => b.at.getTime() - a.at.getTime()) };
  }
  if (kind === "disbursement") {
    const payout = await prisma.disbursement.findUnique({ where: { id }, select: {
      sourceType: true, sourceId: true, amount: true, currency: true, provider: true, status: true,
      externalReferenceId: true, createdAt: true, approvedAt: true, submittedAt: true, paidAt: true, failedAt: true,
      securityClearedAt: true, batchId: true, securityReviewReason: true,
      batch: { select: { createdAt: true, authorizedAt: true, processingStartedAt: true, completedAt: true, status: true } },
      events: { select: { createdAt: true, eventType: true, status: true, amount: true, pgReferenceId: true, fspReferenceId: true } },
    } });
    if (!payout) return null;
    if (payout.batch) {
      const batch = "Batch #" + payout.batchId;
      add(payout.batch.createdAt, batch + " formed");
      add(payout.batch.authorizedAt, batch + " authorized");
      add(payout.batch.processingStartedAt, batch + " processing started");
      add(payout.batch.completedAt, batch + " completed", payout.batch.status);
    }
    if (payout.sourceType === "OWNER_INVOICE") {
      const [release, recoveries] = await Promise.all([
        prisma.payoutRelease.findUnique({
          where: { sourceType_sourceId: { sourceType: payout.sourceType, sourceId: payout.sourceId } },
          select: { createdAt: true, heldAt: true, releasedAt: true, cancelledAt: true, bookingId: true, availableAt: true },
        }),
        prisma.ownerPayoutRecovery.findMany({
          where: { sourceInvoiceId: payout.sourceId },
          select: { id: true, kind: true, amount: true, currency: true, createdAt: true, closedAt: true, repayRequestedAt: true,
            applications: { select: { amount: true, createdAt: true } } },
        }),
      ]);
      if (release) {
        add(release.createdAt, "Owner release created", "Booking #" + release.bookingId);
        add(release.heldAt, "Owner release held");
        add(release.availableAt, "Available for withdrawal");
        add(release.releasedAt, "Owner release processed");
        add(release.cancelledAt, "Owner release cancelled");
      }
      for (const r of recoveries) {
        const name = "Recovery #" + r.id;
        add(r.createdAt, name + " opened", parts(r.kind, money(r.amount, r.currency)));
        add(r.repayRequestedAt, name + " repayment requested");
        for (const item of r.applications) add(item.createdAt, name + " applied", money(item.amount, r.currency));
        add(r.closedAt, name + " closed");
      }
    }
    add(payout.createdAt, "Payout requested", reference(payout.externalReferenceId));
    add(payout.approvedAt, "Payout approved");
    add(payout.submittedAt, "Submitted to provider", payout.provider);
    add(payout.paidAt, "Payout paid", money(payout.amount, payout.currency));
    add(payout.failedAt, "Payout failed");
    add(payout.securityClearedAt, "Security review cleared");
    for (const event of payout.events) add(event.createdAt, event.eventType, parts(event.status, money(event.amount, payout.currency), reference(event.pgReferenceId), reference(event.fspReferenceId)));
    return result("Disbursement #" + id, payout.status, money(payout.amount, payout.currency),
      parts(payout.provider, payout.sourceType + " #" + payout.sourceId, payout.batchId ? "Batch #" + payout.batchId : "", payout.securityReviewReason ? "Review flag recorded" : ""));
  }
  if (kind === "inbox") {
    const eventFields = { id: true, receivedAt: true, eventType: true, processingState: true, processedAt: true, signatureVerified: true };
    const inbox = await prisma.providerEventInbox.findUnique({ where: { id }, select: {
      ...eventFields, matchedIntent: { select: {
        id: true, createdAt: true, settledAt: true, status: true, currency: true, amount: true, sourceType: true, sourceId: true,
        events: { select: eventFields },
        attempts: { select: { id: true, channel: true, normalizedStatus: true, startedAt: true, completedAt: true, providerRef: true } },
        allocations: { select: { targetType: true, targetId: true, amount: true, currency: true, createdAt: true, reversedAt: true } },
        refunds: { select: { id: true, requestedAt: true, completedAt: true, status: true, amount: true, currency: true } },
        disputes: { select: { id: true, openedAt: true, resolvedAt: true, status: true, amount: true, currency: true } },
      } },
    } });
    if (!inbox) return null;
    const intent = inbox.matchedIntent;
    for (const item of intent?.events ?? [inbox]) {
      add(item.receivedAt, "Inbox #" + item.id, parts(item.eventType, item.signatureVerified ? "Signature verified" : "Signature unverified", item.processingState), item.id === id);
      add(item.processedAt, "Inbox #" + item.id + " processed", item.processingState);
    }
    if (!intent) return result("Inbox #" + id, inbox.processingState, "", "No matched payment intent");
    add(intent.createdAt, "Payment intent opened");
    add(intent.settledAt, "Payment settled");
    for (const a of intent.attempts) {
      add(a.startedAt, "Attempt #" + a.id, parts(a.channel, reference(a.providerRef)));
      add(a.completedAt, "Attempt #" + a.id + " completed", a.normalizedStatus);
    }
    for (const a of intent.allocations) {
      const detail = parts(a.targetType + " #" + a.targetId, money(a.amount, a.currency));
      add(a.createdAt, "Allocation recorded", detail);
      add(a.reversedAt, "Allocation reversed", detail);
    }
    for (const r of intent.refunds) {
      add(r.requestedAt, "Refund #" + r.id + " requested", parts(money(r.amount,r.currency), r.status));
      add(r.completedAt, "Refund #" + r.id + " completed", r.status);
    }
    for (const d of intent.disputes) {
      add(d.openedAt, "Dispute #" + d.id + " opened", parts(money(d.amount,d.currency), d.status));
      add(d.resolvedAt, "Dispute #" + d.id + " resolved", d.status);
    }
    return result("Payment intent #" + intent.id, intent.status, money(intent.amount, intent.currency), parts("Inbox #" + id, intent.sourceType + " #" + intent.sourceId));
  }
  const event = await prisma.paymentEvent.findUnique({ where: { id }, select: {
    provider: true, status: true, amount: true, currency: true, invoiceId: true, tourBookingId: true, groupBookingId: true,
    invoice: { select: { id: true, status: true, bookingId: true, issuedAt: true, approvedAt: true, verifiedAt: true, paidAt: true, receiptIssuedAt: true } },
    tourBooking: { select: { id: true, createdAt: true, paymentStatus: true, paidAt: true, payoutRequestedAt: true, payoutApprovedAt: true, payoutPaidAt: true,
      financialTransactions: { select: { kind: true, amount: true, currency: true, status: true, createdAt: true } } } },
    groupBooking: { select: { id: true, createdAt: true, depositPaidAt: true, refundedAt: true, refundAmount: true, currency: true, ownerPayoutPaidAt: true } },
  } });
  if (!event) return null;
  const { invoice, tourBooking: tour, groupBooking: group } = event;
  const context = [event.provider];
  if (invoice) {
    context.push("Invoice #" + invoice.id, "Booking #" + invoice.bookingId, invoice.status);
    add(invoice.issuedAt, "Invoice issued");
    add(invoice.verifiedAt, "Invoice verified");
    add(invoice.approvedAt, "Invoice approved");
    add(invoice.paidAt, "Invoice marked paid");
    add(invoice.receiptIssuedAt, "Receipt issued");
    const paymentCase = await prisma.bookingPaymentCase.findUnique({ where: { bookingId: invoice.bookingId },
      select: { id: true, events: { select: { type: true, createdAt: true } } } });
    if (paymentCase) for (const item of paymentCase.events) add(item.createdAt, item.type, "Payment case #" + paymentCase.id);
  }
  if (tour) {
    context.push("Tour #" + tour.id, tour.paymentStatus);
    add(tour.createdAt, "Tour booked");
    add(tour.paidAt, "Tour paid");
    add(tour.payoutRequestedAt, "Operator payout requested");
    add(tour.payoutApprovedAt, "Operator payout approved");
    add(tour.payoutPaidAt, "Operator paid");
    for (const item of tour.financialTransactions) add(item.createdAt, item.kind, parts(item.status, money(item.amount, item.currency)));
  }
  if (group) {
    context.push("Group booking #" + group.id);
    add(group.createdAt, "Group booking created");
    add(group.depositPaidAt, "Deposit paid");
    add(group.refundedAt, "Refund recorded", money(group.refundAmount, group.currency));
    add(group.ownerPayoutPaidAt, "Owner paid");
  }
  const events = await prisma.paymentEvent.findMany({
    where: invoice ? { invoiceId: invoice.id } : tour ? { tourBookingId: tour.id } : group ? { groupBookingId: group.id } : { id },
    select: { id: true, eventId: true, provider: true, status: true, amount: true, currency: true, paymentChannel: true, createdAt: true, updatedAt: true,
      revenueEntries: { select: { entryType: true, gross: true, currency: true, recognizedAt: true } } },
  });
  for (const item of events) {
    const name = "Payment event #" + item.id;
    add(item.createdAt, name, parts(item.provider, item.paymentChannel, reference(item.eventId), money(item.amount, item.currency)), item.id === id);
    add(item.updatedAt, name + " · latest status", item.status, item.id === id);
    for (const row of item.revenueEntries) add(row.recognizedAt, "Revenue · " + row.entryType, parts(name, money(row.gross, row.currency)));
  }
  return result("Payment event #" + id, event.status, money(event.amount, event.currency), parts(...context));
}
