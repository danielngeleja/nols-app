"use client";

// One payment case: where the guest is stuck, what to do next, and the evidence behind it.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Banknote, Check, CircleDashed, Copy, FileText, Loader2, Radio, UserCog, UserRound, type LucideIcon } from "lucide-react";
import Road from "@/components/bookings/Road";
import PageProblem from "@/components/ui/PageProblem";
import { useNameThisRecord } from "@/lib/adminRecordName";
import apiClient from "@/lib/apiClient";
import { problemOf, whyInWords, type Stop, type Why } from "@/lib/codeQueue";
import css from "./case.module.css";

type CaseDetail = {
  reference: string; status: string; resolution?: string | null; evidenceState: string; stop: Stop; why: Why; createdAt: string; updatedAt: string; customerReference?: string | null;
  booking: { adminReference: string; status: string; propertyTitle: string; guestName: string; guestPhoneMasked: string | null; checkIn: string; checkOut: string; amount: number; codeStatus: string | null; codeIssuedAt: string | null };
  invoices: Array<{ invoiceNumber: string; status: string; expectedAmount: number; paymentRef: string | null; receiptNumber: string | null; paidAt: string | null; createdAt: string; events: Array<{ eventId: string; provider: string; status: string; amount: number; currency: string; createdAt: string }> }>;
  timeline: Array<{ type: string; actorRole: string; note: string | null; metadata?: { channels?: string[]; destinationMasked?: string | null; paymentMethod?: string; approximatePaidAt?: string; payerPhoneLast4?: string; recordedAttempt?: boolean; statementProvider?: string; statementTransactionId?: string; releasedInvoices?: number } | null; createdAt: string }>;
};

type Source = "invoice" | "provider" | "traveller" | "staff" | "system";
type Tone = "good" | "bad";

const TZ = "Africa/Dar_es_Salaam";
const BUSY_STATUSES = ["REPAIRING", "SENDING_CODE"];
const SUCCESS_EVENTS = ["SUCCESS", "SUCCESSFUL", "COMPLETED", "PAID", "SETTLED"];
const FAILED_EVENTS = ["FAILED", "FAILURE", "CANCELLED", "CANCELED", "REJECTED", "EXPIRED", "DECLINED"];
const SOURCE_META: Record<Source, { label: string; Icon: LucideIcon }> = {
  invoice: { label: "Bill", Icon: FileText }, provider: { label: "Provider", Icon: Radio }, traveller: { label: "Guest", Icon: UserRound },
  staff: { label: "Staff", Icon: UserCog }, system: { label: "System", Icon: CircleDashed },
};

function humanize(value?: string | null) { if (!value) return ""; const s = value.replace(/_/g, " ").toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); }
function eat(value?: string | null) {
  if (!value) return "Not recorded";
  return `${new Date(value).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: TZ })} EAT`;
}
function eatDay(value: string) { return new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: TZ }); }
function since(from: string, to: string | number = Date.now()) {
  const minutes = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} days`;
}
function tsh(n: number) { return `TSh ${Number(n || 0).toLocaleString("en-US")}`; }

function CopyRef({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={css.ref} title={`Copy ${label.toLowerCase()}`} onClick={() => { void navigator.clipboard?.writeText(value).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1500); }); }}>
      {label} <b>{value}</b>{done ? <Check aria-hidden /> : <Copy aria-hidden />}
    </button>
  );
}
const providerName = (value: string) => ({ AZAMPAY: "AzamPay", CORALCOMMERCE: "Coral" } as Record<string, string>)[value] ?? value;
const Fact = ({ name, children, bad }: { name: string; children: React.ReactNode; bad?: boolean }) => <div data-bad={bad || undefined}><dt>{name}</dt><dd>{children}</dd></div>;

export default function PaymentCaseDetailPage() {
  const params = useParams();
  const reference = String(params.id || "");
  const [detail, setDetail] = useState<CaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState<unknown>(null);
  const [success, setSuccess] = useState("");
  const [note, setNote] = useState("");
  const [filter, setFilter] = useState<"all" | Source>("all");
  // Closing the case by hand: either no money arrived, or the provider's own
  // statement shows it did. Both need finance OTP and a written reason.
  const [closeMode, setCloseMode] = useState<"" | "not-paid" | "statement">("");
  const [closeNote, setCloseNote] = useState("");
  const [closeConfirmed, setCloseConfirmed] = useState(false);
  const [stmtProvider, setStmtProvider] = useState<"AZAMPAY" | "CORALCOMMERCE">("AZAMPAY");
  const [stmtTransaction, setStmtTransaction] = useState("");
  const [stmtAmount, setStmtAmount] = useState("");

  const load = useCallback(async () => {
    try { const { data } = await apiClient.get(`/api/admin/booking-payment-cases/${encodeURIComponent(reference)}`); setDetail(data.paymentCase); setFailed(null); }
    catch (cause) { setFailed(cause); }
    finally { setLoading(false); }
  }, [reference]);
  useEffect(() => { if (reference) void load(); }, [reference, load]);

  const action = async (path: string, body?: object) => {
    if (!detail) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      const { data } = await apiClient.post(`/api/admin/booking-payment-cases/${encodeURIComponent(detail.reference)}/${path}`, body || {});
      setSuccess(
        path === "check-payment" ? (data?.matched ? "A matching provider confirmation is recorded. Review the repair action." : "No matching provider confirmation is recorded. Follow up with the provider.")
        : path === "close-not-paid" ? `Case closed as not paid.${data?.releasedInvoices ? " The stuck invoice was released." : ""} The traveller was told no payment arrived.`
        : path === "confirm-statement" && data?.status === "REFUND_REQUIRED" ? "Payment recorded from the statement. The booking cannot be honoured, so the case moved to refund review."
        : data?.deliveredVia?.length ? `${path === "confirm-statement" ? "Payment recorded from the statement. " : ""}Confirmation sent via ${data.deliveredVia.join(" and ")}.`
        : path === "confirm-statement" ? "Payment recorded from the statement. The code is ready; resend it securely."
        : "Case updated.");
      setNote(""); setCloseMode(""); setCloseNote(""); setCloseConfirmed(false); setStmtTransaction(""); setStmtAmount("");
      await load();
    } catch (cause) { setError(problemOf(cause)); await load(); }
    finally { setBusy(false); }
  };

  const evidence = useMemo(() => {
    if (!detail) return [];
    const rows: Array<{ key: string; at: string; source: Source; label: string; note: string; tone?: Tone }> = [];
    for (const invoice of detail.invoices) {
      rows.push({ key: `invoice-${invoice.invoiceNumber}`, at: invoice.createdAt, source: "invoice", label: `Invoice ${invoice.invoiceNumber} created`, note: `Expected ${tsh(invoice.expectedAmount)}. Current status ${humanize(invoice.status).toLowerCase()}.` });
      if (invoice.paidAt) rows.push({ key: `paid-${invoice.invoiceNumber}`, at: invoice.paidAt, source: "invoice", label: `Invoice ${invoice.invoiceNumber} settled`, note: `Receipt ${invoice.receiptNumber || "pending"}`, tone: "good" });
      for (const event of invoice.events) {
        const status = event.status.toUpperCase();
        const fromStatement = event.provider === "MANUAL_STATEMENT";
        rows.push({
          key: `provider-${event.eventId}`, at: event.createdAt, source: fromStatement ? "staff" : "provider",
          label: fromStatement
            ? (status === "SUCCESS" ? "Finance recorded money from the provider statement" : "Statement record voided, nothing settled")
            : `${providerName(event.provider)} reported ${humanize(event.status).toLowerCase()}`,
          note: `${tsh(event.amount)} ${event.currency === "TZS" ? "" : event.currency}`.trim() + `, event ${event.eventId}`,
          tone: SUCCESS_EVENTS.includes(status) ? "good" : FAILED_EVENTS.includes(status) ? "bad" : undefined,
        });
      }
    }
    if (detail.booking.codeIssuedAt) rows.push({ key: "code-issued", at: detail.booking.codeIssuedAt, source: "system", label: "Check-in code issued", note: `Status ${humanize(detail.booking.codeStatus || "unknown").toLowerCase()}. The code itself is hidden.`, tone: "good" });
    detail.timeline.forEach((event, index) => {
      const role = event.actorRole.toUpperCase();
      const source: Source = role === "CUSTOMER" ? "traveller" : role === "ADMIN" ? "staff" : "system";
      const extra = [
        event.note,
        event.metadata?.statementProvider ? `${event.metadata.statementProvider} transaction ${event.metadata.statementTransactionId || ""}`.trim() : null,
        event.metadata?.releasedInvoices ? "Stuck invoice released" : null,
        event.metadata?.channels?.length ? `Sent via ${event.metadata.channels.join(" and ")}` : null,
        event.metadata?.destinationMasked,
      ].filter(Boolean).join(", ");
      rows.push({
        key: `case-${index}-${event.createdAt}`, at: event.createdAt, source,
        label: event.type === "CUSTOMER_REPORTED" ? "Traveller reported payment without a code"
          : event.type === "CLOSED_NOT_PAID" ? "Closed: payment did not go through"
          : event.type === "STATEMENT_CONFIRMED" ? "Money confirmed from the provider statement"
          : humanize(event.type),
        note: extra || (source === "traveller" ? "Opened from My bookings" : ""),
        tone: event.type === "CLOSED_NOT_PAID" ? "bad" : event.type === "STATEMENT_CONFIRMED" ? "good" : undefined,
      });
    });
    return rows.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  }, [detail]);

  useNameThisRecord(detail?.booking.guestName);

  if (loading) return <p className={css.loading} role="status"><Loader2 className={css.spin} aria-hidden />Opening the case</p>;
  if (!detail) return <PageProblem what="case" cause={failed} onRetry={load} back={{ href: "/admin/payment-cases", label: "Waiting for a code" }} />;

  // Same rules as before: only an authenticated provider result can repair.
  const stayEnded = new Date(detail.booking.checkOut).getTime() + 24 * 60 * 60 * 1000 <= Date.now();
  const inFlight = BUSY_STATUSES.includes(detail.status);
  const canRepair = !stayEnded && ["PAID_NEEDS_REPAIR", "VERIFIED_EVENT"].includes(detail.evidenceState) && !["RESOLVED", "INVENTORY_CONFLICT", "REFUND_REQUIRED"].includes(detail.status);
  const canResend = !stayEnded && detail.evidenceState === "CODE_READY";
  const stalled = inFlight && Date.now() - new Date(detail.updatedAt).getTime() >= 10 * 60_000;
  const canRefund = ["PAID_NEEDS_REPAIR", "VERIFIED_EVENT"].includes(detail.evidenceState) || detail.status === "INVENTORY_CONFLICT";
  const report = detail.timeline.find((event) => event.type === "CUSTOMER_REPORTED");

  // What the provider last said, across every invoice on the booking.
  const providerEvents = detail.invoices.flatMap((invoice) => invoice.events.map((event) => ({ ...event, invoice }))).sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const lastProvider = providerEvents[providerEvents.length - 1] || null;
  const lastStatus = lastProvider?.status.toUpperCase() || "";
  const providerFailed = FAILED_EVENTS.includes(lastStatus);
  const invoiceStillProcessing = detail.invoices.some((invoice) => invoice.status === "PROCESSING");

  const closedNotPaid = detail.status === "RESOLVED" && detail.resolution === "NOT_PAID";
  const moneyRecorded = detail.invoices.some((invoice) => invoice.invoiceNumber.startsWith("INV-") && (["PAID", "CUSTOMER_PAID"].includes(invoice.status) || invoice.events.some((event) => event.status.toUpperCase() === "SUCCESS")));
  const settleInvoice = detail.invoices.find((invoice) => invoice.invoiceNumber.startsWith("INV-")) || null;
  const canClose = !["RESOLVED", "INVENTORY_CONFLICT", "REFUND_REQUIRED"].includes(detail.status) && !inFlight && !moneyRecorded;
  const canConfirmStatement = canClose && Boolean(settleInvoice) && !["CODE_READY", "PAID_NEEDS_REPAIR", "VERIFIED_EVENT"].includes(detail.evidenceState);
  const stmtAmountNumber = Number(stmtAmount.replace(/[^0-9]/g, ""));
  const stmtAmountMatches = settleInvoice ? stmtAmountNumber > 0 && Math.abs(stmtAmountNumber - settleInvoice.expectedAmount) <= 1 : false;
  const closeReady = closeNote.trim().length >= 10 && closeConfirmed && (closeMode === "not-paid" || (stmtTransaction.trim().length >= 6 && stmtAmountMatches));

  // The provider's last answer says more than "not confirmed", so it is named here.
  const words = { title: "", body: whyInWords({ kind: "CASE", why: detail.why }) };
  const verdict: { title: string; body: string } =
    closedNotPaid ? { title: "Closed, no money arrived", body: "Nothing was marked paid. The guest was told to pay again, or to send the provider's receipt." }
    : detail.status === "RESOLVED" ? { title: "The guest has the code", body: detail.resolution === "PROVIDER_STATEMENT" ? "Finance found the money on the provider's own statement, and the code was sent." : "This case is finished. You can send the code again if the guest lost it." }
    : detail.why === "ROOM" || detail.why === "REFUND" ? { ...words, title: "Paid, but the room is not free" }
    : detail.why === "STAY_ENDED" ? { ...words, title: "The stay is over" }
    : detail.why === "NOT_MADE" ? { ...words, title: "The money is confirmed" }
    : detail.why === "READY" ? { ...words, title: "The code is ready" }
    : detail.why === "WORKING" || detail.why === "STUCK" ? { ...words, title: detail.why === "WORKING" ? "In progress" : "It stopped halfway" }
    : detail.why === "CANCELLED" ? { ...words, title: "The booking was cancelled" }
    : providerFailed ? { title: "The provider says this payment failed", body: `${providerName(lastProvider!.provider)} said so ${since(lastProvider!.createdAt)} ago${invoiceStillProcessing ? ", but the bill still says processing" : ""}. Ask the guest for their receipt and check with the provider.` }
    : lastProvider ? { title: "The provider has not finished", body: `The last answer from ${providerName(lastProvider.provider)} was ${humanize(lastProvider.status).toLowerCase()}, ${since(lastProvider.createdAt)} ago. Check it again, then ask them.` }
    : { ...words, title: "No answer from the provider yet" };

  // Traveller's reference against what the provider and invoices recorded.
  const supplied = detail.customerReference?.trim().toLowerCase() || "";
  const knownRefs = detail.invoices.flatMap((invoice) => [invoice.paymentRef, invoice.receiptNumber, ...invoice.events.map((event) => event.eventId)]).filter(Boolean).map((value) => String(value).toLowerCase());
  const referenceMatch = supplied ? knownRefs.some((value) => value === supplied || value.includes(supplied)) : null;


  const counts = evidence.reduce<Record<string, number>>((acc, row) => { acc[row.source] = (acc[row.source] || 0) + 1; return acc; }, {});
  const shown = filter === "all" ? evidence : evidence.filter((row) => row.source === filter);

  const { title, body } = verdict, repairable = canRepair && !inFlight, sendable = canResend && !inFlight;
  const best = repairable ? "repair" : sendable ? "resend" : stalled ? "recover" : "check";
  const button = (name: "repair" | "resend" | "recover" | "check", path: string, label: string) => (
    <button type="button" disabled={busy} className={best === name ? css.go : css.plain} onClick={() => void action(path)}>{busy && best === name ? <Loader2 className={css.spin} aria-hidden /> : null}{label}</button>
  );

  return (
    <div className={css.page}>
      <Link href="/admin/payment-cases" className={css.back}><ArrowLeft aria-hidden />Waiting for a code</Link>

      <section className={css.top}>
        <header>
          <div><h1>{detail.booking.guestName}</h1><p>{detail.booking.propertyTitle}, {eatDay(detail.booking.checkIn)} to {eatDay(detail.booking.checkOut)}</p></div>
          <div><b>{tsh(detail.booking.amount)}</b><p>{detail.status === "RESOLVED" ? "Reported" : "Waiting"} {since(detail.createdAt)}{detail.status === "RESOLVED" ? " ago" : ""}</p></div>
        </header>
        <Road stop={detail.stop} named look={detail.why === "WORKING" ? "busy" : closedNotPaid ? "closed" : "stuck"} />
        <div className={css.now}>
          <h2>{title}</h2><p>{body}</p>
          {error ? <p role="alert" className={css.bad}>{error}</p> : null}{success ? <p role="status" className={css.good}>{success}</p> : null}
          <div className={css.acts}>
            {repairable ? button("repair", "repair", "Make and send the code") : null}
            {sendable ? button("resend", "resend", "Send the code") : null}
            {stalled ? button("recover", "recover", "Open it again") : null}
            {detail.status === "RESOLVED" && !sendable ? null : button("check", "check-payment", "Check the payment")}
          </div>
          {inFlight && !stalled ? <p>Started {since(detail.updatedAt)} ago. If it stops halfway, you can open it again after 10 minutes.</p> : null}
        </div>
        <footer><CopyRef label="Case" value={detail.reference} /><Link href={`/admin/bookings/${encodeURIComponent(detail.booking.adminReference)}`}>Open the booking</Link></footer>
      </section>

      {(detail.status !== "RESOLVED" && !inFlight) || canClose ? (
        <section className={css.card} aria-label="Settle this case">
          {detail.status !== "RESOLVED" && !inFlight ? (
            <div className={css.part}>
              <label htmlFor="case-note">What happens next <small>At least 10 letters. It stays on the case.</small></label>
              <textarea id="case-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={2} placeholder="For example: asked AzamPay, answer tomorrow" />
              <div className={css.acts}>
                <button type="button" className={css.plain} disabled={busy || note.trim().length < 10} onClick={() => void action("next-step", { status: "AWAITING_PROVIDER", note })}>Waiting for the provider</button>
                {canRefund ? <button type="button" className={css.plain} disabled={busy || note.trim().length < 10} onClick={() => void action("next-step", { status: "REFUND_REQUIRED", note })}>Send to refund review</button> : null}
              </div>
            </div>
          ) : null}
          {canClose ? (
            <div className={css.part}>
              <p className={css.name}>The provider answered <small>Needs your finance code. It is saved with your name.</small></p>
              <div className={css.pick} role="radiogroup" aria-label="What the provider said">
                {([["not-paid", "No money arrived", true], ["statement", "The money is on their statement", canConfirmStatement]] as const).map(([key, label, enabled]) => (
                  <button key={key} type="button" role="radio" aria-checked={closeMode === key} disabled={!enabled || busy} onClick={() => { setCloseMode(closeMode === key ? "" : key); setCloseConfirmed(false); if (key === "statement" && settleInvoice && !stmtAmount) setStmtAmount(String(settleInvoice.expectedAmount)); }}><i aria-hidden>{closeMode === key ? <Check /> : null}</i>{label}</button>
                ))}
              </div>
              {closeMode ? (
                <div className={css.form}>
                  {closeMode === "statement" && settleInvoice ? (
                    <div className={css.fields}>
                      <div><p className={css.name}>Provider</p><div className={css.two} role="group" aria-label="Provider">{(["AZAMPAY", "CORALCOMMERCE"] as const).map((value) => <button key={value} type="button" aria-pressed={stmtProvider === value} onClick={() => setStmtProvider(value)}>{value === "AZAMPAY" ? "AzamPay" : "Coral"}</button>)}</div></div>
                      <label>Their transaction ID<input value={stmtTransaction} onChange={(event) => setStmtTransaction(event.target.value.trim())} maxLength={80} placeholder="Exactly as they show it" /></label>
                      <label>Amount received, TSh<input value={stmtAmount} onChange={(event) => setStmtAmount(event.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" aria-invalid={Boolean(stmtAmount) && !stmtAmountMatches} /><small data-bad={(stmtAmount && !stmtAmountMatches) || undefined}>The bill expects {tsh(settleInvoice.expectedAmount)}</small></label>
                    </div>
                  ) : null}
                  <label htmlFor="close-note">{closeMode === "not-paid" ? "What the provider said" : "Where you checked it"} <small>At least 10 letters.</small></label>
                  <textarea id="close-note" value={closeNote} onChange={(event) => setCloseNote(event.target.value)} maxLength={500} rows={2} placeholder={closeMode === "not-paid" ? "For example: Coral says the card was declined, no money taken" : "For example: AzamPay merchant portal, settled 19 Oct 21:32"} />
                  <button type="button" role="checkbox" aria-checked={closeConfirmed} className={css.tick} onClick={() => setCloseConfirmed(!closeConfirmed)}><i aria-hidden>{closeConfirmed ? <Check /> : null}</i>{closeMode === "not-paid"
                    ? "The provider confirmed that no money from this guest reached NoLSAF. The guest will be told."
                    : "I saw this transaction in the provider's own statement or portal, for this amount, not in a screenshot from the guest. The booking is confirmed and the code is sent."}</button>
                  <div className={css.acts}>
                    <button type="button" className={closeMode === "not-paid" ? css.warm : css.go} disabled={busy || !closeReady} onClick={() => void action(closeMode === "not-paid" ? "close-not-paid" : "confirm-statement", closeMode === "not-paid"
                      ? { note: closeNote.trim(), confirmNoMoney: true }
                      : { provider: stmtProvider, transactionId: stmtTransaction.trim(), amount: stmtAmountNumber, note: closeNote.trim(), confirmStatement: true })}>{busy ? <Loader2 className={css.spin} aria-hidden /> : null}{closeMode === "not-paid" ? "Close as not paid" : "Save the payment and send the code"}</button>
                    <button type="button" className={css.plain} disabled={busy} onClick={() => { setCloseMode(""); setCloseConfirmed(false); }}>Cancel</button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      <section className={`${css.card} ${css.sides}`} aria-label="What each side says">
        <div>
          <h2><UserRound aria-hidden />The guest says</h2>
          <dl>
            <Fact name="Reference" bad={referenceMatch === false}>{detail.customerReference ?? "Not given"}{referenceMatch === true ? <small>Matches our records</small> : referenceMatch === false ? <small>Not in any provider record</small> : null}</Fact>
            <Fact name="Paid with">{report?.metadata?.paymentMethod ? humanize(report.metadata.paymentMethod) : "Not given"}</Fact>
            <Fact name="Paid around">{report?.metadata?.approximatePaidAt ? eat(report.metadata.approximatePaidAt) : "Not given"}</Fact>
            <Fact name="Payer phone ends">{report?.metadata?.payerPhoneLast4 || "Not given"}</Fact>
            <Fact name="Reported">{eat(report ? report.createdAt : detail.createdAt)}</Fact>
            <Fact name="Booking phone">{detail.booking.guestPhoneMasked || "Not saved"}</Fact>
          </dl>
        </div>
        <div>
          <h2><Banknote aria-hidden />The provider says</h2>
          <dl>
            <Fact name="Last answer" bad={providerFailed}>{lastProvider ? `${humanize(lastProvider.status)}, ${providerName(lastProvider.provider)}` : "Nothing yet"}{lastProvider ? <small>{eat(lastProvider.createdAt)}</small> : null}</Fact>
            <Fact name="Answers">{providerEvents.length}</Fact>
            {detail.invoices.map((invoice) => <Fact key={invoice.invoiceNumber} name={`Bill ${invoice.invoiceNumber}`} bad={providerFailed && invoice.status === "PROCESSING"}>{humanize(invoice.status)}{providerFailed && invoice.status === "PROCESSING" ? <small>Still open although the payment failed</small> : null}</Fact>)}
            <Fact name="Check-in code">{detail.booking.codeStatus ? humanize(detail.booking.codeStatus) : "Not made"}</Fact>
          </dl>
        </div>
        <p>{report?.metadata?.recordedAttempt === false ? "No payment attempt was saved when this was reported, so what the guest says is only a clue. " : ""}A code is made only when the provider's answer or their own statement matches the bill. It goes to the booking phone and the confirmed account email.</p>
      </section>

      <section className={css.card} aria-label="What happened">
        <div className={css.tabs} role="group" aria-label="Show">
          {(["all", "provider", "invoice", "traveller", "staff", "system"] as const).filter((key) => key === "all" || counts[key]).map((key) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{key === "all" ? "What happened" : SOURCE_META[key].label}<small>{key === "all" ? evidence.length : counts[key]}</small></button>)}
        </div>
        <ol className={css.story}>
          {shown.map((row) => { const { Icon, label } = SOURCE_META[row.source]; return (
            <li key={row.key} data-tone={row.tone}><i title={label} aria-hidden><Icon /></i><div><b>{row.label}</b>{row.note ? <p>{row.note}</p> : null}</div><time dateTime={row.at}>{eat(row.at)}</time></li>
          ); })}
        </ol>
      </section>
    </div>
  );
}
