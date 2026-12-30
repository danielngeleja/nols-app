"use client";

// Ask for a payout on something already approved in its own place. The payee's
// account is found and checked with AzamPay before the request can be made.

import { useState } from "react";
import { ArrowRight, BadgeCheck, Loader2, PlusCircle, SearchCheck, TriangleAlert } from "lucide-react";
import apiClient from "@/lib/apiClient";
import DisbursementModal from "./DisbursementModal";
import { SOURCES, providerName, tidyName, whatWentWrong } from "./payoutWords";
import css from "./desk.module.css";

export type RequestDraft = { sourceType: string; sourceId: string; payoutAccountId: string; remarks: string; from?: { name: string; provider: string; number: string } };
type Found = { id: number; provider: string; number: string; name: string; ok: boolean; warning: string | null };

export default function NewRequest({ draft, onDone, onClose }: { draft: RequestDraft; onDone: () => void; onClose: () => void }) {
  const [form, setForm] = useState(draft), [busy, setBusy] = useState<"" | "find" | "make">(""), [problem, setProblem] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const sourceId = Number(form.sourceId), accountId = Number(form.payoutAccountId), known = Number.isInteger(sourceId) && sourceId > 0;
  const change = (part: Partial<RequestDraft>) => { setForm((now) => ({ ...now, ...part, payoutAccountId: "", from: undefined })); setFound(null); setProblem(""); };

  const find = async () => {
    setBusy("find"); setProblem(""); setFound(null); setForm((now) => ({ ...now, payoutAccountId: "", from: undefined }));
    try {
      const { account, verificationWarning } = (await apiClient.post("/api/admin/disbursements/payout-accounts/provision", { sourceType: form.sourceType, sourceId })).data ?? {};
      if (!account?.id) { setProblem("No payout account was found for this payee."); return; }
      const ok = Boolean(account.isVerified);
      setFound({ id: Number(account.id), provider: String(account.provider || ""), number: String(account.accountNumber || ""), name: String(account.accountName || "Account holder"), ok, warning: verificationWarning ? String(verificationWarning) : null });
      if (ok) setForm((now) => ({ ...now, payoutAccountId: String(account.id) }));
    } catch (cause) { setProblem(whatWentWrong(cause, "The payee's account could not be found.")); } finally { setBusy(""); }
  };
  const make = async () => {
    setBusy("make"); setProblem("");
    try {
      await apiClient.post("/api/admin/disbursements", { sourceType: form.sourceType, sourceId, payoutAccountId: accountId, remarks: form.remarks.trim() || undefined });
      onDone();
    } catch (cause) { setProblem(whatWentWrong(cause, "The request could not be made.")); setBusy(""); }
  };

  const account = found ?? (form.from ? { ...form.from, ok: true, warning: "From the failed payout. It is checked again before anything is sent." } : null);
  const ready = known && Number.isInteger(accountId) && accountId > 0 && (!found || found.ok);
  return (
    <DisbursementModal title={draft.from ? "Request it again" : "New payout request"} subtitle="For something already approved in its own place" icon={<PlusCircle className="h-5 w-5" />} onClose={onClose} locked={Boolean(busy)}
      footer={<div className={css.row}>{problem ? <p role="alert" className={css.wrong}>{problem}</p> : null}<button type="button" className={css.main} disabled={!ready || Boolean(busy)} onClick={() => void make()}>{busy === "make" ? <Loader2 className={css.turn} aria-hidden /> : null}Make the request<ArrowRight aria-hidden /></button></div>}>
      <div className={css.form}>
        <label><span>What is it for?</span><select value={form.sourceType} disabled={Boolean(busy)} onChange={(event) => change({ sourceType: event.target.value })}>{Object.entries(SOURCES).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
        <label><span>Its number</span><input inputMode="numeric" value={form.sourceId} disabled={Boolean(busy)} placeholder="The invoice, booking, trip or payout number" onChange={(event) => change({ sourceId: event.target.value.replace(/\D/g, "") })} /></label>
        {account ? (
          <div className={css.found} data-bad={!account.ok || undefined}>{account.ok ? <BadgeCheck aria-hidden /> : <TriangleAlert aria-hidden />}<p><b>{tidyName(account.name)}</b><span>{providerName(account.provider)} · {account.number}</span>{account.warning ? <small>{account.warning}</small> : !account.ok ? <small>AzamPay could not confirm this account, so it cannot be paid.</small> : null}</p></div>
        ) : null}
        <button type="button" className={css.quiet} disabled={!known || Boolean(busy)} onClick={() => void find()}>{busy === "find" ? <Loader2 className={css.turn} aria-hidden /> : <SearchCheck aria-hidden />}{busy === "find" ? "Checking with AzamPay" : account ? "Check the account again" : "Find the payee's account"}</button>
        <label><span>Note, if any</span><input value={form.remarks} maxLength={300} disabled={Boolean(busy)} onChange={(event) => setForm((now) => ({ ...now, remarks: event.target.value }))} /></label>
      </div>
    </DisbursementModal>
  );
}
