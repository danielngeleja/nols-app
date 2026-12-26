"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Download, Loader2, Send } from "lucide-react";
import apiClient from "@/lib/apiClient";
import PageProblem from "@/components/ui/PageProblem";
import { Agree, CLAIM_TIME, claimDue, ClaimLine, ClaimSent, ClaimStay, claimStepOf } from "@/components/owner-payouts/ClaimParts";
import { formatEat, formatTzs } from "@/components/owner-payouts/shared";
import stay from "@/components/owner/owner-stay.module.css";
import css from "@/components/owner-payouts/claim.module.css";

type Invoice = {
  id: number; invoiceReference: string; invoiceNumber: string | null; status: string;
  total: string | number; subtotal: number; taxPercent: number; taxAmount: number;
  issuedAt: string | null; createdAt: string; verifiedAt: string | null; approvedAt: string | null; paidAt: string | null;
  sentAt?: string | null; late?: boolean; nolsafAlerted?: boolean;
  receiptNumber: string | null; paymentRef: string | null;
  senderName: string; senderPhone: string | null; receiverName: string; receiverEmail: string | null;
  booking: { guestName: string | null; checkIn: string; checkOut: string; user?: { fullName: string | null; name: string | null } | null; property: { title: string } | null } | null;
};

/** Where the invoice is and who acts next. */
const WHERE: Record<string, { title: string; says: string }> = {
  DRAFT: { title: "Ready to send", says: "Send this invoice to NoLSAF to start your payout. Our team checks every claim first." },
  REQUESTED: { title: "Sent to NoLSAF", says: "Our team is checking the stay against the check-in record. We email you when it is paid." },
  VERIFIED: { title: "Checked", says: "The stay is confirmed. The payout is waiting for approval." },
  APPROVED: { title: "Approved", says: "Your money is being prepared for your payout account." },
  PROCESSING: { title: "On its way", says: "The money is being sent to your payout account." },
  PAID: { title: "Paid", says: "The money has been sent. Your receipt is ready." },
  REJECTED: { title: "Not approved", says: "NoLSAF did not approve this invoice." },
};

export default function InvoicePage() {
  const params = useParams<{ id?: string | string[] }>();
  const id = String((Array.isArray(params?.id) ? params.id[0] : params?.id) ?? "");
  const router = useRouter();
  /** Came from the claim page, where the invoice was made but did not go out. */
  const query = useSearchParams();
  const unsent = query?.get("unsent") === "1";
  /** The success moment belongs to the send itself: opening the invoice again shows the normal page. */
  const [justSent, setJustSent] = useState(query?.get("sent") === "1");
  useEffect(() => { if (query?.get("sent")) window.history.replaceState(null, "", window.location.pathname); }, [query]);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async (alive: () => boolean = () => true) => {
    setProblem(null);
    try {
      const { data } = await apiClient.get<Invoice>(`/api/owner/invoices/${encodeURIComponent(id)}`);
      if (!alive()) return;
      setNow(Date.now());
      setInvoice(data);
      // An old link with a row number moves to the reference.
      if (/^\d+$/.test(id) && data.invoiceReference) router.replace(`/owner/invoices/${encodeURIComponent(data.invoiceReference)}`);
    } catch (err) {
      if (alive()) setProblem(err ?? true);
    }
  }, [id, router]);
  useEffect(() => {
    let here = true;
    void load(() => here);
    return () => { here = false; };
  }, [load]);

  if (problem) return <PageProblem what="invoice" cause={problem} back={{ href: "/owner/payouts/older-claims", label: "Claims" }} onRetry={() => void load()} />;
  if (!invoice) return <div className="w-full pb-6"><div className={stay.card} role="status" aria-label="Loading the invoice"><div className={stay.wait}><i /><i /><i /></div></div></div>;

  const status = String(invoice.status ?? "").toUpperCase();
  const where = WHERE[status] ?? { title: "Being handled", says: "NoLSAF is working on this invoice." };
  const receipt = status === "PAID" || Boolean(invoice.receiptNumber);
  const waiting = ["DRAFT", "REQUESTED", "VERIFIED", "APPROVED", "PROCESSING"].includes(status);
  const tax = Number(invoice.taxAmount) || 0;

  const send = async () => {
    if (!agreed || sending) return;
    setSending(true);
    setTrouble(null);
    try {
      const { data } = await apiClient.post<{ status?: string; alreadySubmitted?: boolean }>(`/api/owner/invoices/${encodeURIComponent(id)}/submit`);
      const status = data?.status ?? "REQUESTED";
      setInvoice((old) => old && { ...old, status, sentAt: old.sentAt ?? (data?.alreadySubmitted ? null : new Date().toISOString()) });
      setJustSent(true);
    } catch (err: any) {
      // Stays on the withdrawal flow are taken out on Payouts, not claimed by invoice.
      if (err?.response?.data?.code === "USE_WITHDRAW") { router.push("/owner/payouts"); return; }
      setTrouble("The invoice was not sent. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  };

  // The server draws both papers: the invoice while it is open, the payout receipt once paid.
  const download = async () => {
    if (saving) return;
    setSaving(true);
    setTrouble(null);
    try {
      const { data } = await apiClient.get(receipt ? `/api/owner/revenue/invoices/${invoice.id}/receipt.pdf` : `/api/owner/invoices/${encodeURIComponent(invoice.invoiceReference ?? id)}/invoice.pdf`, { responseType: "blob" });
      const url = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${String((receipt && invoice.receiptNumber) || invoice.invoiceNumber || "invoice").replace(/[^a-zA-Z0-9._-]+/g, "-")}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      setTrouble("The PDF did not download. Try again in a moment.");
    } finally {
      setSaving(false);
    }
  };

  const facts: Array<[string, string | null | undefined]> = [
    ["Invoice", invoice.invoiceNumber],
    ["Created", formatEat(invoice.issuedAt ?? invoice.createdAt, false)],
    ["Before tax", tax > 0 ? formatTzs(invoice.subtotal) : null],
    [`Tax ${Number(invoice.taxPercent) || 0}%`, tax > 0 ? formatTzs(tax) : null],
    ["Receipt", receipt ? invoice.receiptNumber : null],
    ["Payment reference", receipt ? invoice.paymentRef : null],
    ["Paid on", receipt && invoice.paidAt ? formatEat(invoice.paidAt) : null],
  ];
  return (
    <div className="w-full pb-6">
      <article className={stay.card}>
        <div className={stay.lineTop}><Link href="/owner/payouts/older-claims" className={stay.back}><ArrowLeft aria-hidden /> Claims</Link></div>
        {justSent && status === "REQUESTED" ? <ClaimSent amount={invoice.total} sentAt={invoice.sentAt} /> : <><header className={css.head}>
          <div role="status">
            <h1>{where.title}</h1>
            <p>{where.says}{status === "REJECTED" && <> <Link href="/owner/support" className={stay.back}>Ask NoLSAF why</Link></>}{waiting && !invoice.late && <> {CLAIM_TIME}{status !== "DRAFT" && invoice.sentAt && <> Expected by {claimDue(invoice.sentAt)}.</>}</>}</p>
          </div>
          <div className={css.sum}><span>{status === "PAID" ? "You received" : status === "REJECTED" ? "Asked for" : "You receive"}</span><b>{formatTzs(invoice.total)}</b></div>
        </header>
        <ClaimLine at={claimStepOf(status)} stopped={status === "REJECTED"} now={now} dates={[invoice.issuedAt ?? invoice.createdAt, invoice.sentAt, invoice.verifiedAt, invoice.approvedAt, invoice.paidAt]} />
        {invoice.late && <p className={css.note}>This has taken more than 5 hours. {invoice.nolsafAlerted ? "NoLSAF has been alerted." : "Please tell NoLSAF."} <Link href="/owner/support">Contact NoLSAF</Link></p>}</>}
        <ClaimStay
          guest={invoice.booking?.guestName ?? invoice.booking?.user?.fullName ?? invoice.booking?.user?.name} home={invoice.booking?.property?.title}
          checkIn={invoice.booking?.checkIn} checkOut={invoice.booking?.checkOut} now={now}
          from={{ name: invoice.senderName, note: invoice.senderPhone }} to={{ name: invoice.receiverName, note: invoice.receiverEmail }}
        />
        <dl className={css.facts}>
          {facts.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {receipt && <img src={`/api/owner/revenue/invoices/${invoice.id}/receipt/qr.png`} alt="Scan to check this receipt" />}
        </dl>
        {status === "DRAFT" && unsent && !trouble && <p className={css.note} role="alert">Your invoice is saved but it did not reach NoLSAF. Send it again below.</p>}
        {trouble && <p className={css.note} role="alert">{trouble}</p>}
        <footer className={stay.end}>
          {status === "DRAFT" && <Agree on={agreed} onChange={setAgreed} disabled={sending} />}
          <div className={`${stay.buttons} ${css.right}`}>
            <button type="button" className={stay.ghost} disabled={saving} onClick={() => void download()}>
              {saving ? <Loader2 className={css.spin} aria-hidden /> : <Download aria-hidden />} {receipt ? "Receipt PDF" : "Invoice PDF"}
            </button>
            {status === "DRAFT" && (
              <button type="button" className={`${stay.go} ${css.off}`} disabled={!agreed || sending} onClick={() => void send()}>
                {sending ? <><Loader2 className={css.spin} aria-hidden /> Sending</> : <><Send aria-hidden /> Send to NoLSAF</>}
              </button>
            )}
          </div>
        </footer>
      </article>
    </div>
  );
}
