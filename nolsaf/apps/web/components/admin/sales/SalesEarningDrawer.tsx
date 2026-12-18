"use client";

/**
 * One earning in full, for the reviewer: the arithmetic, the stay it came from,
 * the payout it is locked in, and every step in its history. Read-only.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ExternalLink, Loader2, X } from "lucide-react";
import apiClient from "@/lib/apiClient";

type Detail = {
  commission: {
    reference: string;
    type: string;
    status: string;
    partner: { agentCode: string; name: string | null };
    property: string | null;
    contractNumber: string | null;
    description: string | null;
    currency: string;
    grossAmount: number;
    taxAmount: number;
    processingFeeAmount: number;
    refundAmount: number;
    discountAmount: number;
    eligibleNetRevenue: number;
    commissionRate: number;
    commissionAmount: number;
    earnedAt: string;
    eligibleAt: string | null;
    reversalReason: string | null;
    adjustmentReason: string | null;
    heldReason: string | null;
    booking: { reference: string; status: string; checkIn: string | null; checkOut: string | null } | null;
    payout: { referenceNumber: string; status: string; requestedAt: string; paidAt: string | null } | null;
    offsets: Array<{ status: string; amount: number; at: string }>;
  };
  history: Array<{ action: string; by: string; at: string; reason: string | null }>;
};

const money = (value: number, currency = "TZS") => `${currency} ${Number(value || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const human = (value: string) => {
  const text = String(value || "").replace(/^SALES_(COMMISSION_)?/, "").replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const eat = (value: string | null, withTime = false) =>
  value
    ? `${new Date(value).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}), timeZone: "Africa/Dar_es_Salaam" })}${withTime ? " EAT" : ""}`
    : "Not set";

export default function SalesEarningDrawer({ commissionId, onClose }: { commissionId: number | null; onClose: () => void }) {
  const still = Boolean(useReducedMotion());
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (commissionId == null) return;
    let alive = true;
    setDetail(null);
    setError("");
    apiClient.get(`/api/admin/sales/commissions/${commissionId}/detail`)
      .then(({ data }) => { if (alive) setDetail(data); })
      .catch((cause: any) => { if (alive) setError(cause?.response?.data?.error || "Could not load this earning."); });
    return () => { alive = false; };
  }, [commissionId]);

  useEffect(() => {
    if (commissionId == null) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [commissionId, onClose]);

  const c = detail?.commission;
  const deductions = c ? [
    ["Tax", c.taxAmount],
    ["Processing fees", c.processingFeeAmount],
    ["Refunds", c.refundAmount],
    ["Discounts", c.discountAmount],
  ].filter(([, v]) => Number(v) > 0) as Array<[string, number]> : [];

  return (
    <AnimatePresence>
      {commissionId != null ? (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Earning detail">
          <motion.button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 cursor-default border-0 bg-black/30" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: still ? 0 : 0.2 }} />
          <motion.aside
            className="absolute inset-y-0 right-0 box-border flex w-full max-w-md flex-col bg-white shadow-2xl"
            initial={{ x: still ? 0 : "100%" }}
            animate={{ x: 0 }}
            exit={{ x: still ? 0 : "100%" }}
            transition={still ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 38 }}
          >
            <div className="bg-[#0b2420] px-5 pb-5 pt-4 text-white">
              <div className="flex items-center justify-between gap-3">
                <p className="m-0 font-mono text-[11px] text-emerald-300/80">{c?.reference || " "}</p>
                <button type="button" onClick={onClose} aria-label="Close" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-white/10 text-white hover:bg-white/20"><X className="h-4 w-4" /></button>
              </div>
              {c ? (
                <>
                  <p className={`m-0 mt-2 text-3xl font-bold tabular-nums tracking-tight ${c.commissionAmount < 0 ? "text-rose-300" : "text-white"}`}>{money(c.commissionAmount, c.currency)}</p>
                  <p className="m-0 mt-1 text-sm text-emerald-100">{c.partner.name || "Partner"} <span className="font-mono text-xs text-emerald-300/80">{c.partner.agentCode}</span></p>
                  <p className="m-0 mt-0.5 text-xs text-emerald-200/80">{human(c.type)}{c.property ? ` · ${c.property}` : ""} · <span className="font-semibold text-white">{human(c.status)}</span></p>
                </>
              ) : null}
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
              {error ? <p className="m-0 text-sm text-rose-700">{error}</p> : null}
              {!c && !error ? <p className="m-0 flex items-center gap-2 text-sm text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading</p> : null}
              {c ? (
                <>
                  {c.heldReason || c.reversalReason || c.adjustmentReason ? (
                    <p className={`m-0 rounded-lg px-3 py-2 text-xs ${c.reversalReason ? "bg-rose-50 text-rose-800" : "bg-amber-50 text-amber-900"}`}>
                      {c.reversalReason ? `Reversed: ${c.reversalReason}` : c.heldReason ? `Held: ${c.heldReason}` : `Adjustment: ${c.adjustmentReason}`}
                    </p>
                  ) : null}

                  <section>
                    <h3 className="m-0 text-xs font-semibold text-neutral-500">How it was worked out</h3>
                    <dl className="m-0 mt-2 space-y-1.5 text-sm">
                      <div className="flex justify-between gap-3"><dt className="text-neutral-500">Gross revenue</dt><dd className="m-0 tabular-nums text-neutral-800">{money(c.grossAmount, c.currency)}</dd></div>
                      {deductions.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-neutral-500">{k}</dt><dd className="m-0 tabular-nums text-rose-600">- {money(v, c.currency)}</dd></div>)}
                      <div className="flex justify-between gap-3 border-0 border-t border-solid border-neutral-100 pt-1.5"><dt className="font-medium text-neutral-700">Eligible revenue</dt><dd className="m-0 font-semibold tabular-nums text-neutral-900">{money(c.eligibleNetRevenue, c.currency)}</dd></div>
                      <div className="flex justify-between gap-3 rounded-lg bg-emerald-50 px-2.5 py-1.5"><dt className="font-semibold text-emerald-800">At {c.commissionRate}%</dt><dd className="m-0 font-bold tabular-nums text-emerald-800">{money(c.commissionAmount, c.currency)}</dd></div>
                    </dl>
                  </section>

                  <section className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-solid border-neutral-200 p-3">
                      <h3 className="m-0 text-xs font-semibold text-neutral-500">Source</h3>
                      {c.booking ? (
                        <>
                          <p className="m-0 mt-1 text-sm text-neutral-800">Stay, {human(c.booking.status)}</p>
                          <p className="m-0 text-[11px] text-neutral-500">{eat(c.booking.checkIn)} to {eat(c.booking.checkOut)}</p>
                          <Link href={`/admin/bookings/${c.booking.reference}`} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 no-underline hover:underline">Open booking <ExternalLink className="h-3 w-3" /></Link>
                        </>
                      ) : (
                        <p className="m-0 mt-1 text-sm text-neutral-800">{(c.description || "Ledger entry").replace(/\s*#\d+/g, "")}</p>
                      )}
                    </div>
                    <div className="rounded-xl border border-solid border-neutral-200 p-3">
                      <h3 className="m-0 text-xs font-semibold text-neutral-500">Payout</h3>
                      {c.payout ? (
                        <>
                          <p className="m-0 mt-1 font-mono text-sm text-neutral-900">{c.payout.referenceNumber}</p>
                          <p className="m-0 text-[11px] text-neutral-500">{human(c.payout.status)}{c.payout.paidAt ? `, paid ${eat(c.payout.paidAt)}` : ""}</p>
                        </>
                      ) : <p className="m-0 mt-1 text-sm text-neutral-500">Not in a payout</p>}
                      {c.contractNumber ? <p className="m-0 mt-1 text-[11px] text-neutral-500">Agreement <span className="font-mono">{c.contractNumber}</span></p> : null}
                    </div>
                  </section>

                  {c.offsets.length ? (
                    <section>
                      <h3 className="m-0 text-xs font-semibold text-neutral-500">Clawback</h3>
                      {c.offsets.map((o, i) => <p key={i} className="m-0 mt-1 text-sm text-rose-700">{money(o.amount, c.currency)} offset on {eat(o.at)} ({human(o.status)})</p>)}
                    </section>
                  ) : null}

                  <section>
                    <h3 className="m-0 text-xs font-semibold text-neutral-500">History</h3>
                    <ol className="relative m-0 mt-3 list-none space-y-3 p-0 pl-5">
                      <span className="absolute bottom-1 left-[5px] top-1 w-px bg-neutral-200" aria-hidden />
                      <li className="relative">
                        <span className="absolute -left-5 top-1 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                        <p className="m-0 text-sm text-neutral-900">Earned</p>
                        <p className="m-0 text-[11px] text-neutral-500">{eat(c.earnedAt, true)}</p>
                      </li>
                      {detail!.history.map((h, i) => (
                        <li key={i} className="relative">
                          <span className={`absolute -left-5 top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white ${/REVERS|REJECT/.test(h.action) ? "bg-rose-500" : "bg-neutral-400"}`} />
                          <p className="m-0 text-sm text-neutral-900">{human(h.action)} <span className="text-neutral-500">by {h.by}</span></p>
                          <p className="m-0 text-[11px] text-neutral-500">{eat(h.at, true)}</p>
                          {h.reason ? <p className="m-0 mt-0.5 text-xs text-neutral-600">{h.reason}</p> : null}
                        </li>
                      ))}
                    </ol>
                  </section>
                </>
              ) : null}
            </div>
          </motion.aside>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
