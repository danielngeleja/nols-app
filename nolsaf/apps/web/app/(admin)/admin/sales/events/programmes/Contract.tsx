"use client";

import { useRef, useState } from "react";
import { FileText, Loader2, Upload } from "lucide-react";
import DatePickerField from "@/components/DatePickerField";
import SalesDialog, { dialogLabel, dialogPrimary } from "@/components/sales/SalesDialog";
import apiClient from "@/lib/apiClient";
import { useFinanceRetry } from "@/lib/useFinanceRetry";
import { inWords, type Sponsor } from "./model";
import css from "./programmes.module.css";

const MOST = 10 * 1024 * 1024;

/** Records that a sponsor signed: the two days and the paper itself. It needs the finance code. */
export default function Contract({ url, sponsor, until, onClose, onDone }: { url: string; sponsor: Sponsor; /** The last day this contract is needed. */ until: string | null; onClose: () => void; onDone: () => void }) {
  const [signedOn, setSignedOn] = useState(""), [endsOn, setEndsOn] = useState(""), [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), layer = useRef<HTMLDivElement>(null), { keep } = useFinanceRetry();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam" }).format(new Date());
  const choose = (picked: File | undefined) => {
    if (!picked) return;
    if (picked.type !== "application/pdf") setError("Attach the contract as a PDF.");
    else if (picked.size > MOST) setError("The file is larger than 10 MB.");
    else { setFile(picked); setError(""); }
  };
  const send = async () => {
    if (!file) return;
    setBusy(true); setError("");
    const body = new FormData(); body.append("signedOn", signedOn); body.append("endsOn", endsOn); body.append("file", file);
    try { await apiClient.post(url, body); onDone(); }
    catch (cause: any) { if (!keep(cause, () => void send())) setError(cause?.response?.data?.error || "The contract was not saved. Try again."); setBusy(false); }
  };
  const date = { twoMonths: false, squared: true, strongBorder: true, widthClassName: "w-full mt-1.5", portalContainerRef: layer } as const;
  return (
    <SalesDialog title={`${sponsor.name} has signed`} note="Owners, sales partners and guests can see the name from now on" onClose={onClose}
      footer={<button type="button" className={dialogPrimary} disabled={busy || !signedOn || !endsOn || !file} onClick={() => void send()}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Record the contract</button>}>
      {error ? <p role="alert" className="m-0 mb-3 rounded-md bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{error}</p> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className={dialogLabel}>Signed on<DatePickerField label="Signed on" placeholder="Choose the day" value={signedOn} onChangeAction={(day) => setSignedOn(day.slice(0, 10))} max={today} allowPast {...date} /></div>
        <div className={dialogLabel}>Contract ends<DatePickerField label="Contract ends" placeholder="Choose the day" value={endsOn} onChangeAction={(day) => setEndsOn(day.slice(0, 10))} min={today} allowPast={false} {...date} /></div>
      </div>
      {until ? <p role="status" className={`m-0 mt-2 text-[12.5px] leading-5 ${endsOn && endsOn < until ? "font-semibold text-[#8a4526]" : "text-neutral-600"}`}>{endsOn && endsOn < until ? `This ends too early. It is needed until ${inWords(until)}.` : `Needed until ${inWords(until)}${sponsor.role === "TITLE" ? ", the last event day" : ", while owners are paid through them"}.`}</p> : null}
      <label className={css.file} data-has={file ? "" : undefined}><input type="file" accept="application/pdf" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />{file ? <FileText aria-hidden /> : <Upload aria-hidden />}<span><b>{file ? file.name : "Add the signed contract"}</b><small>{file ? `${(file.size / 1_048_576).toFixed(1)} MB. Press to choose another` : "PDF, up to 10 MB. Kept private"}</small></span></label>
      <div ref={layer} />
    </SalesDialog>
  );
}
