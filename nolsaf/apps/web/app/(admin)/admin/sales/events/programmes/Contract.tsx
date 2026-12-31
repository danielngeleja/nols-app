"use client";

import { useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import DatePickerField from "@/components/DatePickerField";
import SalesDialog, { dialogField, dialogLabel, dialogPrimary } from "@/components/sales/SalesDialog";
import apiClient from "@/lib/apiClient";
import { useFinanceRetry } from "@/lib/useFinanceRetry";
import { inWords, type Sponsor } from "./model";

/** Records that a sponsor signed: the number on the contract and its two days. It needs the finance code. */
export default function Contract({ url, sponsor, until, onClose, onDone }: { url: string; sponsor: Sponsor; /** The last day this contract is needed. */ until: string | null; onClose: () => void; onDone: () => void }) {
  const [signedOn, setSignedOn] = useState(""), [endsOn, setEndsOn] = useState(""), [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), layer = useRef<HTMLDivElement>(null), { keep } = useFinanceRetry();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam" }).format(new Date());
  const send = async () => {
    setBusy(true); setError("");
    try { await apiClient.post(url, { number, signedOn, endsOn }); onDone(); }
    catch (cause: any) { if (!keep(cause, () => void send())) setError(cause?.response?.data?.error || "The contract was not saved. Try again."); setBusy(false); }
  };
  const date = { twoMonths: false, squared: true, strongBorder: true, widthClassName: "w-full mt-1.5", portalContainerRef: layer } as const;
  return (
    <SalesDialog title={`${sponsor.name} has signed`} note="Owners, sales partners and guests can see the name from now on" onClose={onClose}
      footer={<button type="button" className={dialogPrimary} disabled={busy || !signedOn || !endsOn || number.trim().length < 3} onClick={() => void send()}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Record the contract</button>}>
      {error ? <p role="alert" className="m-0 mb-3 rounded-md bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{error}</p> : null}
      <label className={`${dialogLabel} mb-4`}>Contract number<input data-field-focus="" autoFocus value={number} maxLength={60} placeholder="As written on the contract" autoComplete="off" onChange={(e) => setNumber(e.target.value)} className={`${dialogField} h-11 uppercase placeholder:normal-case`} /></label>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className={dialogLabel}>Signed on<DatePickerField label="Signed on" placeholder="Choose the day" value={signedOn} onChangeAction={(day) => setSignedOn(day.slice(0, 10))} max={today} allowPast {...date} /></div>
        <div className={dialogLabel}>Contract ends<DatePickerField label="Contract ends" placeholder="Choose the day" value={endsOn} onChangeAction={(day) => setEndsOn(day.slice(0, 10))} min={today} allowPast={false} {...date} /></div>
      </div>
      {until ? <p role="status" className={`m-0 mt-2 text-[12.5px] leading-5 ${endsOn && endsOn < until ? "font-semibold text-[#8a4526]" : "text-neutral-600"}`}>{endsOn && endsOn < until ? `This ends too early. It is needed until ${inWords(until)}.` : `Needed until ${inWords(until)}${sponsor.role === "TITLE" ? ", the last event day" : ", while owners are paid through them"}.`}</p> : null}
      <div ref={layer} />
    </SalesDialog>
  );
}
