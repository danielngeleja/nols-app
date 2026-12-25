/**
 * Payout Eligibility — reads the four existing money-out flows
 *
 * Each of Owner/Operator (Invoice), Tours (TourBooking), Drivers
 * (TransportPayout) and Sales Partners (SalesPayoutRequest) already runs
 * its own approval workflow before a payout is ready to leave NoLSAF. This
 * module is the single place that knows how to read "is this source ready
 * to be disbursed, and who gets paid" from each of those four tables, so
 * the shared Disbursement ledger (ledger.ts) never has to special-case a
 * flow itself.
 *
 * A source is eligible only when its own flow has already reached its
 * approved-but-unpaid state — this module never approves anything itself,
 * it only reads a decision made elsewhere.
 */

import { prisma } from "@nolsaf/prisma";
// Value import, not `import type`: confirmedCustomerPayment constructs a
// Prisma.Decimal at runtime when an invoice has no settled payment events.
import { Prisma } from "@prisma/client";
import { isAdvanceRow, loadAdvanceTotalsFor, loadOperatorStanding } from "../../lib/tourPayouts.js";
import { checkAdvanceExposure } from "../../lib/tourPayoutControls.js";
import { balanceAfterAdvances, tourPayoutPolicyAt } from "../../lib/tourPayoutPolicy.js";
import { guestPaymentProblem } from "../../lib/tourGuestPayment.js";
import { quoteBalanceWithRecovery } from "../../lib/tourRecoveryOffset.js";
import { guestCheckInAlertAccepted } from "../../lib/checkInConfirmationSms.js";
import { tenancyPayoutSource } from "../../lib/longStay/payout.js";
import { eligibleEventTransfer } from "../../lib/eventHireBookings.js";

/**
 * TOUR_BOOKING pays a tour's balance after the trip; TOUR_ADVANCE pays one
 * pre-trip advance tranche (sourceId = TourFinancialTransaction.id). Keeping
 * the advance its own source lets a booking carry two disbursements without
 * breaking the "one live payout per source" guarantee (activeSourceKey).
 */
/** TENANCY pays a long-stay landlord the first month less commission (lib/longStay/payout.ts). */
export type PayoutSourceType = "OWNER_INVOICE" | "OWNER_WITHDRAWAL" | "TOUR_BOOKING" | "TOUR_ADVANCE" | "DRIVER_TRIP" | "SALES_PAYOUT" | "TENANCY" | "EVENT_HIRE";

export class PayoutIneligibleError extends Error {
  constructor(
    readonly sourceType: PayoutSourceType,
    readonly sourceId: number,
    readonly reason: string
  ) {
    super(`Payout source ${sourceType}:${sourceId} is not eligible: ${reason}`);
    this.name = "PayoutIneligibleError";
  }
}

/**
 * The operator's unpaid recoveries absorb this whole balance, so there is no
 * money to send. Approving the balance settles it as an offset instead
 * (settleBalanceByRecoveryOffset in lib/tourRecoveryOffset.ts).
 */
export class BalanceFullyOffsetError extends PayoutIneligibleError {
  constructor(sourceId: number, readonly grossBalance: number) {
    super("TOUR_BOOKING", sourceId, `the whole balance of ${grossBalance} settles the operator's unpaid recovery; approving it applies the offset and no money is sent`);
    this.name = "BalanceFullyOffsetError";
  }
}

export interface EligiblePayoutSource {
  sourceType: PayoutSourceType;
  sourceId: number;
  /** User who should be paid — must own the PayoutAccount used for this disbursement. */
  payeeUserId: number;
  amount: Prisma.Decimal;
  currency: string;
}

/** Decimal comparison tolerance, matching the callback amount check in azampay/disbursement/contract.ts. */
const AMOUNT_TOLERANCE = 0.01;
const OWNER_INVOICE_PAYOUT_CURRENCY = "TZS";
const CUSTOMER_INVOICE_PREFIX = "INV-";

export class PaymentCurrencyMismatchError extends Error {
  constructor(
    readonly paymentSource: string,
    readonly expectedCurrency: string,
    readonly receivedCurrencies: readonly string[]
  ) {
    super(
      `${paymentSource} has successful payment events in ${receivedCurrencies.join(", ")}, ` +
        `but its payout currency is ${expectedCurrency}`
    );
    this.name = "PaymentCurrencyMismatchError";
  }
}

async function sumConfirmedCustomerPayment(
  where: Prisma.PaymentEventWhereInput,
  expectedCurrency: string,
  paymentSource: string
): Promise<Prisma.Decimal> {
  const normalizedExpected = expectedCurrency.trim().toUpperCase();
  const settledByCurrency = await prisma.paymentEvent.groupBy({
    by: ["currency"],
    where: { ...where, status: "SUCCESS" },
    _sum: { amount: true },
  });

  const unexpectedCurrencies: string[] = settledByCurrency
    .map((row): string => String(row.currency).trim().toUpperCase())
    .filter((currency: string) => currency !== normalizedExpected);
  if (unexpectedCurrencies.length > 0) {
    throw new PaymentCurrencyMismatchError(
      paymentSource,
      normalizedExpected,
      [...new Set(unexpectedCurrencies)]
    );
  }

  return settledByCurrency
    .filter((row) => String(row.currency).trim().toUpperCase() === normalizedExpected)
    .reduce(
      (sum, row) => sum.plus(row._sum.amount ?? 0),
      new Prisma.Decimal(0)
    );
}

/**
 * How much provider-confirmed customer money NoLSAF holds against one invoice.
 *
 * Reads PaymentEvent, not Invoice.status. PaymentEvent rows are written by the
 * provider webhook and carry a unique provider eventId, so a mutable invoice
 * status or an admin-supplied reference cannot manufacture collection evidence.
 */
export async function confirmedCustomerPayment(
  invoiceId: number,
  expectedCurrency: string
): Promise<Prisma.Decimal> {
  return sumConfirmedCustomerPayment(
    { invoiceId },
    expectedCurrency,
    `Invoice ${invoiceId}`
  );
}

/**
 * How much customer money was confirmed for a marketplace accommodation
 * booking. Customer checkout and owner payout intentionally use two different
 * Invoice rows: INV-* receives the provider PaymentEvent, while OINV-* is the
 * owner's claim and later becomes the OWNER_INVOICE disbursement source.
 * Therefore an owner payout must resolve collection through bookingId rather
 * than looking for a PaymentEvent on the OINV-* row itself.
 */
export async function confirmedCustomerPaymentForBooking(
  bookingId: number,
  expectedCurrency: string
): Promise<Prisma.Decimal> {
  return sumConfirmedCustomerPayment(
    {
      invoice: {
        is: {
          bookingId,
          invoiceNumber: { startsWith: CUSTOMER_INVOICE_PREFIX },
        },
      },
    },
    expectedCurrency,
    `Booking ${bookingId}`
  );
}

async function loadOwnerInvoice(sourceId: number): Promise<EligiblePayoutSource> {
  const partial = await prisma.payoutWithdrawalAllocation.findFirst({ where: { invoiceId: sourceId, cancelledAt: null }, select: { id: true } });
  if (partial) throw new PayoutIneligibleError("OWNER_INVOICE", sourceId, "this invoice already has an amount-based withdrawal; the full invoice cannot also be paid");
  const invoice = await prisma.invoice.findUnique({
    where: { id: sourceId },
    select: { id: true, ownerId: true, bookingId: true, status: true, netPayable: true, total: true },
  });
  if (!invoice) throw new PayoutIneligibleError("OWNER_INVOICE", sourceId, "invoice not found");
  if (invoice.status !== "APPROVED") {
    throw new PayoutIneligibleError("OWNER_INVOICE", sourceId, `invoice status is ${invoice.status}, expected APPROVED`);
  }

  // netPayable is the owner's share and the only payable figure. This used to
  // fall back to `total`, which is the customer-paid gross INCLUDING NoLSAF's
  // commission and the driver's transport fare — so a row with a null
  // netPayable did not pay slightly too much, it paid away the commission and
  // the fare as well. A missing net amount is a refusal, never a larger number.
  if (invoice.netPayable == null) {
    throw new PayoutIneligibleError(
      "OWNER_INVOICE",
      sourceId,
      "netPayable is not set; `total` is the customer-paid gross including commission and transport fare and must never be disbursed to the owner"
    );
  }
  if (!(Number(invoice.netPayable) > 0)) {
    throw new PayoutIneligibleError("OWNER_INVOICE", sourceId, `netPayable is ${invoice.netPayable.toString()}, expected a positive amount`);
  }

  // Solvency gate: never pay out more than was actually collected for this
  // booking. The owner claim is OINV-* while the provider-confirmed customer
  // payment belongs to the separate INV-* row for the same booking. Following
  // bookingId keeps the gate fail-closed without falsely reporting zero merely
  // because the two legitimate records have different invoice IDs.
  let collected: Prisma.Decimal;
  try {
    collected = await confirmedCustomerPaymentForBooking(invoice.bookingId, OWNER_INVOICE_PAYOUT_CURRENCY);
  } catch (error) {
    if (error instanceof PaymentCurrencyMismatchError) {
      throw new PayoutIneligibleError("OWNER_INVOICE", sourceId, error.message);
    }
    throw error;
  }
  if (Number(collected) + AMOUNT_TOLERANCE < Number(invoice.netPayable)) {
    throw new PayoutIneligibleError(
      "OWNER_INVOICE",
      sourceId,
      `confirmed customer payment is ${collected.toString()} but the owner payout is ${invoice.netPayable.toString()}; ` +
        `no disbursement may exceed the money actually collected for this booking`
    );
  }

  // Owner policy 6.3.3: debts from earlier refunds or chargebacks are
  // deducted from this claim. The deductions are their own rows, so the
  // claim keeps its original netPayable and the payable is derived here.
  const recovered = await prisma.ownerPayoutRecoveryApplication.aggregate({
    where: { invoiceId: sourceId },
    _sum: { amount: true },
  });
  const payable = invoice.netPayable.minus(recovered._sum.amount ?? 0);
  if (!(Number(payable) > AMOUNT_TOLERANCE)) {
    throw new PayoutIneligibleError("OWNER_INVOICE", sourceId, "the whole claim was used to recover an earlier refund or chargeback");
  }

  return {
    sourceType: "OWNER_INVOICE",
    sourceId,
    payeeUserId: invoice.ownerId,
    amount: payable,
    currency: OWNER_INVOICE_PAYOUT_CURRENCY,
  };
}

async function loadOwnerWithdrawal(sourceId: number): Promise<EligiblePayoutSource> {
  const challenge = await prisma.payoutWithdrawalChallenge.findUnique({
    where: { id: sourceId }, include: { allocations: { where: { cancelledAt: null } } },
  });
  if (!challenge || challenge.planVersion !== 2 || !challenge.usedAt ||
    !["PROCESSING", "DONE"].includes(challenge.handoffStatus ?? "") || !challenge.allocations.length ||
    !challenge.payoutAccountId || !challenge.accountFingerprint) {
    throw new PayoutIneligibleError("OWNER_WITHDRAWAL", sourceId, "confirmed withdrawal is not ready for payment");
  }
  const amount = Number(challenge.totalAmount);
  if (!Number.isFinite(amount) || amount <= 0 || challenge.currency !== "TZS") {
    throw new PayoutIneligibleError("OWNER_WITHDRAWAL", sourceId, "withdrawal amount or currency is invalid");
  }
  let gross = 0;
  let recovery = 0;
  for (const allocation of challenge.allocations) {
    const [release, invoice] = await Promise.all([
      prisma.payoutRelease.findUnique({ where: { id: allocation.releaseId }, select: {
        id: true, sourceId: true, ownerId: true, bookingId: true, status: true,
      } }),
      prisma.invoice.findUnique({ where: { id: allocation.invoiceId }, select: {
        ownerId: true, bookingId: true, status: true, netPayable: true,
      } }),
    ]);
    if (!release || !invoice || release.ownerId !== challenge.userId || invoice.ownerId !== challenge.userId ||
      release.sourceId !== allocation.invoiceId || release.bookingId !== invoice.bookingId ||
      release.status !== "AVAILABLE" || invoice.netPayable == null ||
      !["DRAFT", "REQUESTED", "VERIFIED", "APPROVED"].includes(invoice.status)) {
      throw new PayoutIneligibleError("OWNER_WITHDRAWAL", sourceId, "one booking claim or release changed");
    }
    const [booking, cancellation, recovered, allocated, legacy] = await Promise.all([
      prisma.booking.findUnique({ where: { id: release.bookingId }, select: {
        status: true, code: { select: { status: true, usedAt: true, usedByOwner: true } },
      } }),
      prisma.cancellationRequest.findFirst({ where: { bookingId: release.bookingId, status: {
        in: ["SUBMITTED", "REVIEWING", "NEED_INFO", "APPROVED", "REFUND_PENDING", "REFUNDED"],
      } }, select: { id: true } }),
      prisma.ownerPayoutRecoveryApplication.aggregate({ where: { invoiceId: allocation.invoiceId }, _sum: { amount: true } }),
      prisma.payoutWithdrawalAllocation.aggregate({ where: { invoiceId: allocation.invoiceId, cancelledAt: null }, _sum: { grossAmount: true } }),
      prisma.disbursement.findFirst({ where: { sourceType: "OWNER_INVOICE", sourceId: allocation.invoiceId, status: { not: "FAILED" } }, select: { id: true } }),
    ]);
    if (!booking || !["CHECKED_IN", "CHECKED_OUT"].includes(String(booking.status).toUpperCase()) ||
      booking.code?.status !== "USED" || !booking.code.usedAt || booking.code.usedByOwner !== true ||
      cancellation || legacy || !(await guestCheckInAlertAccepted(release.bookingId))) {
      throw new PayoutIneligibleError("OWNER_WITHDRAWAL", sourceId, "booking, dispute, check-in or guest alert changed");
    }
    if (Number(allocated._sum.grossAmount ?? 0) > Number(invoice.netPayable) + AMOUNT_TOLERANCE ||
      Number(recovered._sum.amount ?? 0) + AMOUNT_TOLERANCE < Number(allocation.recoveryTarget)) {
      throw new PayoutIneligibleError("OWNER_WITHDRAWAL", sourceId, "booking allocation or recovery amount does not reconcile");
    }
    const collected = await confirmedCustomerPaymentForBooking(release.bookingId, "TZS");
    if (Number(collected) + AMOUNT_TOLERANCE < Number(invoice.netPayable)) {
      throw new PayoutIneligibleError("OWNER_WITHDRAWAL", sourceId, "confirmed guest payment does not cover the owner claim");
    }
    gross += Number(allocation.grossAmount);
    recovery += Number(allocation.recoveryDeduction);
  }
  // A withdrawal's gross may include recovery deductions from earlier refunds.
  // The immutable challenge binds both gross allocations and net cash sent.
  const plan = challenge.allocationPlan;
  const savedByRelease = new Map<number, any>(Array.isArray(plan)
    ? plan.map((row: any) => [Number(row?.releaseId), row]) : []);
  if (!Array.isArray(plan) || plan.length !== challenge.allocations.length ||
    savedByRelease.size !== challenge.allocations.length ||
    Math.abs(gross - recovery - amount) > AMOUNT_TOLERANCE ||
    challenge.allocations.some((allocation) => {
      const saved = savedByRelease.get(allocation.releaseId);
      return !saved || Number(saved.releaseId) !== allocation.releaseId ||
        Number(saved.invoiceId) !== allocation.invoiceId ||
        Math.abs(Number(saved.grossAmount) - Number(allocation.grossAmount)) > AMOUNT_TOLERANCE ||
        Math.abs(Number(saved.recoveryDeduction) - Number(allocation.recoveryDeduction)) > AMOUNT_TOLERANCE ||
        Math.abs(Number(saved.recoveryTarget) - Number(allocation.recoveryTarget)) > AMOUNT_TOLERANCE;
    })) {
    throw new PayoutIneligibleError("OWNER_WITHDRAWAL", sourceId, "withdrawal plan does not reconcile");
  }
  return { sourceType: "OWNER_WITHDRAWAL", sourceId, payeeUserId: challenge.userId,
    amount: new Prisma.Decimal(amount), currency: "TZS" };
}

async function loadTourBooking(sourceId: number): Promise<EligiblePayoutSource> {
  const booking = await prisma.tourBooking.findUnique({
    where: { id: sourceId },
    select: {
      id: true,
      status: true,
      paymentStatus: true,
      paidAt: true,
      payoutStatus: true,
      operatorPayoutAmount: true,
      operatorAgentId: true,
      currency: true,
      operator: { select: { userId: true } },
    },
  });
  if (!booking) throw new PayoutIneligibleError("TOUR_BOOKING", sourceId, "tour booking not found");
  if (booking.payoutStatus !== "APPROVED") {
    throw new PayoutIneligibleError("TOUR_BOOKING", sourceId, `payoutStatus is ${booking.payoutStatus}, expected APPROVED`);
  }
  const unpaid = guestPaymentProblem(booking);
  if (unpaid) throw new PayoutIneligibleError("TOUR_BOOKING", sourceId, unpaid);

  // Never release operator money while a traveller case is unresolved — it
  // turns a simple payout hold into a post-disbursement recovery debt. This
  // was previously enforced only in the retired manual "disburse" action;
  // it must live here now since this is the only remaining path to a payout.
  const openCase = await prisma.tourCase.findFirst({
    where: {
      tourBookingId: sourceId,
      status: { in: ["OPEN", "ACKNOWLEDGED", "ESCALATED", "UNDER_REVIEW", "ELIGIBLE", "APPROVED"] },
    },
    select: { id: true, type: true },
  });
  if (openCase) {
    throw new PayoutIneligibleError(
      "TOUR_BOOKING",
      sourceId,
      `case #${openCase.id} (${String(openCase.type).toLowerCase()}) is open for this booking, resolve it first`
    );
  }

  // The balance is the net share minus every advance already paid, and it
  // waits for any advance still moving through finance so the two can never
  // be paid against the same money twice.
  const advances = await loadAdvanceTotalsFor(sourceId);
  if (advances.inFlight > 0) {
    throw new PayoutIneligibleError("TOUR_BOOKING", sourceId, "an advance for this booking is still being processed, pay or reject it first");
  }
  const balance = balanceAfterAdvances(Number(booking.operatorPayoutAmount), advances.paid);
  if (balance <= 0) {
    throw new PayoutIneligibleError("TOUR_BOOKING", sourceId, "advances already cover the full operator share, there is no balance to pay");
  }

  // An unpaid recovery from an earlier cancelled trip is taken from this
  // balance first (policy 6.4). The ledger applies it when the payout is paid.
  const quote = await quoteBalanceWithRecovery(prisma, {
    bookingId: sourceId,
    operatorAgentId: booking.operatorAgentId,
    currency: booking.currency,
    grossBalance: balance,
  });
  if (quote.net <= 0.005) throw new BalanceFullyOffsetError(sourceId, balance);

  return {
    sourceType: "TOUR_BOOKING",
    sourceId,
    payeeUserId: booking.operator.userId,
    amount: new Prisma.Decimal(quote.net),
    currency: booking.currency,
  };
}

/**
 * A pre-trip advance tranche. Eligible when NoLSAF finance approved the
 * advance row, the booking is still live, no case is open, and the advances
 * paid plus this one stay within the policy cap of the operator's net share.
 */
async function loadTourAdvance(sourceId: number): Promise<EligiblePayoutSource> {
  const row = await prisma.tourFinancialTransaction.findUnique({
    where: { id: sourceId },
    select: {
      id: true,
      kind: true,
      status: true,
      amount: true,
      currency: true,
      metadata: true,
      booking: {
        select: {
          id: true,
          status: true,
          paymentStatus: true,
          paidAt: true,
          operatorPayoutAmount: true,
          operatorAgentId: true,
          operator: { select: { userId: true } },
        },
      },
    },
  });
  if (!row || row.kind !== "PAYOUT" || !isAdvanceRow(row.metadata)) {
    throw new PayoutIneligibleError("TOUR_ADVANCE", sourceId, "advance record not found");
  }
  if (row.status !== "APPROVED") {
    throw new PayoutIneligibleError("TOUR_ADVANCE", sourceId, `advance status is ${row.status}, expected APPROVED`);
  }
  const bookingStatus = String(row.booking.status || "").toUpperCase();
  if (["CANCELED", "CANCELLED", "REFUNDED"].includes(bookingStatus)) {
    throw new PayoutIneligibleError("TOUR_ADVANCE", sourceId, `booking is ${bookingStatus}, an advance can no longer be paid`);
  }
  const unpaid = guestPaymentProblem(row.booking);
  if (unpaid) throw new PayoutIneligibleError("TOUR_ADVANCE", sourceId, unpaid);
  const openCase = await prisma.tourCase.findFirst({
    where: {
      tourBookingId: row.booking.id,
      status: { in: ["OPEN", "ACKNOWLEDGED", "ESCALATED", "UNDER_REVIEW", "ELIGIBLE", "APPROVED"] },
    },
    select: { id: true, type: true },
  });
  if (openCase) {
    throw new PayoutIneligibleError(
      "TOUR_ADVANCE",
      sourceId,
      `case #${openCase.id} (${String(openCase.type).toLowerCase()}) is open for this booking, resolve it first`
    );
  }
  const advances = await loadAdvanceTotalsFor(row.booking.id);
  const maxPercent = tourPayoutPolicyAt(new Date()).terms.advanceMaxPercent;
  const cap = (Number(row.booking.operatorPayoutAmount) * maxPercent) / 100;
  if (advances.paid + Number(row.amount) > cap + AMOUNT_TOLERANCE) {
    throw new PayoutIneligibleError(
      "TOUR_ADVANCE",
      sourceId,
      `advances would reach ${advances.paid + Number(row.amount)}, above the ${maxPercent}% cap of ${cap}`
    );
  }

  // The operator's open advances across all unfinished trips must stay inside
  // their tier limit. Re-checked here, at payment time, because claims on
  // different trips can pass their own checks at the same moment and a limit
  // can be lowered after approval. This row is APPROVED, so it is already
  // counted in the exposure.
  const standing = await loadOperatorStanding({ id: row.booking.operatorAgentId, userId: row.booking.operator.userId });
  const exposure = await checkAdvanceExposure({
    operatorAgentId: row.booking.operatorAgentId,
    tier: standing.tier,
    addAmount: Number(row.amount),
    currency: row.currency,
    alreadyCounted: true,
  });
  if (!exposure.ok) {
    throw new PayoutIneligibleError("TOUR_ADVANCE", sourceId, exposure.message);
  }

  return {
    sourceType: "TOUR_ADVANCE",
    sourceId,
    payeeUserId: row.booking.operator.userId,
    amount: row.amount,
    currency: row.currency,
  };
}

async function loadDriverTrip(sourceId: number): Promise<EligiblePayoutSource> {
  const payout = await prisma.transportPayout.findUnique({
    where: { id: sourceId },
    select: { id: true, status: true, driverId: true, netPaid: true, currency: true },
  });
  if (!payout) throw new PayoutIneligibleError("DRIVER_TRIP", sourceId, "transport payout not found");
  if (payout.status !== "APPROVED") {
    throw new PayoutIneligibleError("DRIVER_TRIP", sourceId, `status is ${payout.status}, expected APPROVED`);
  }
  return { sourceType: "DRIVER_TRIP", sourceId, payeeUserId: payout.driverId, amount: payout.netPaid, currency: payout.currency };
}

async function loadSalesPayout(sourceId: number): Promise<EligiblePayoutSource> {
  const request = await prisma.salesPayoutRequest.findUnique({
    where: { id: sourceId },
    select: {
      id: true,
      status: true,
      approvedAmount: true,
      deductionAmount: true,
      withholdingTaxAmount: true,
      netPaidAmount: true,
      requestedAmount: true,
      currency: true,
      salesPartner: { select: { userId: true } },
    },
  });
  if (!request) throw new PayoutIneligibleError("SALES_PAYOUT", sourceId, "sales payout request not found");
  if (request.status !== "APPROVED") {
    throw new PayoutIneligibleError("SALES_PAYOUT", sourceId, `status is ${request.status}, expected APPROVED`);
  }

  // netPaidAmount is the payable figure. This used to read
  // `approvedAmount ?? requestedAmount`, both of which are GROSS of the
  // deduction that admin.sales.finance.ts records at approval time — so every
  // approved advance recovery, penalty and clawback was audited, shown back in
  // the response, and then silently not applied when the money went out.
  if (request.netPaidAmount == null) {
    throw new PayoutIneligibleError(
      "SALES_PAYOUT",
      sourceId,
      "netPaidAmount is not set; approvedAmount and requestedAmount are gross of deductions and must never be disbursed"
    );
  }
  if (!(Number(request.netPaidAmount) > 0)) {
    throw new PayoutIneligibleError("SALES_PAYOUT", sourceId, `netPaidAmount is ${request.netPaidAmount.toString()}, expected a positive amount`);
  }

  // The row carries its own arithmetic, so verify it still reconciles rather
  // than trusting one column in isolation. A row whose net no longer equals
  // approved minus deduction was edited outside the approval path, which is
  // the one thing a stored-total design cannot otherwise detect.
  if (request.approvedAmount != null) {
    // Withholding tax is part of the approval arithmetic (it stays with NoLSAF
    // for remittance to TRA), so it must be subtracted here too.
    const expected =
      Number(request.approvedAmount) - Number(request.deductionAmount ?? 0) - Number(request.withholdingTaxAmount ?? 0);
    if (Math.abs(expected - Number(request.netPaidAmount)) > AMOUNT_TOLERANCE) {
      throw new PayoutIneligibleError(
        "SALES_PAYOUT",
        sourceId,
        `amounts do not reconcile: approved ${request.approvedAmount.toString()} minus deduction ` +
          `${request.deductionAmount?.toString() ?? "0"} minus withholding tax ${request.withholdingTaxAmount?.toString() ?? "0"} ` +
          `is ${expected}, but netPaidAmount is ${request.netPaidAmount.toString()}`
      );
    }
  }

  return {
    sourceType: "SALES_PAYOUT",
    sourceId,
    payeeUserId: request.salesPartner.userId,
    amount: request.netPaidAmount,
    currency: request.currency,
  };
}

/** Loads and validates a payout source. Throws PayoutIneligibleError if it is not found or not yet approved-but-unpaid in its own flow. */
export async function loadEligiblePayoutSource(
  sourceType: PayoutSourceType,
  sourceId: number
): Promise<EligiblePayoutSource> {
  switch (sourceType) {
    case "EVENT_HIRE": {
      const source = await eligibleEventTransfer(prisma, sourceId);
      if (!source.ok) throw new PayoutIneligibleError("EVENT_HIRE", sourceId, source.reason);
      return { sourceType: "EVENT_HIRE", sourceId, payeeUserId: source.payeeUserId, amount: new Prisma.Decimal(source.amount), currency: source.currency };
    }
    case "OWNER_INVOICE":
      return loadOwnerInvoice(sourceId);
    case "OWNER_WITHDRAWAL":
      return loadOwnerWithdrawal(sourceId);
    case "TOUR_BOOKING":
      return loadTourBooking(sourceId);
    case "TOUR_ADVANCE":
      return loadTourAdvance(sourceId);
    case "DRIVER_TRIP":
      return loadDriverTrip(sourceId);
    case "SALES_PAYOUT":
      return loadSalesPayout(sourceId);
    case "TENANCY": {
      const source = await tenancyPayoutSource(prisma, sourceId);
      if (!source.ok) throw new PayoutIneligibleError("TENANCY", sourceId, source.reason);
      return { sourceType: "TENANCY", sourceId, payeeUserId: source.payeeUserId, amount: new Prisma.Decimal(source.amount), currency: source.currency };
    }
    default:
      throw new PayoutIneligibleError(sourceType, sourceId, `unknown source type`);
  }
}
