"use client";

import { useEffect, useState } from "react";
import { BedDouble, HandHeart, Hotel, Landmark, Loader2, Printer, Ticket, type LucideIcon } from "lucide-react";
import { Note, Waiting } from "@/components/admin/sales/SalesCard";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import apiClient from "@/lib/apiClient";
import { GIVEN_TO, PRIVATE, sponsorReportHtml, type SponsorResult } from "@/lib/sponsorReport";
import { sealAndPrint } from "../results/printEventReport";
import { inWords, n, places, roomsIn, tsh } from "./model";
import css from "./programmes.module.css";
import run from "./run.module.css";

const money = (value: number | null) => (value == null ? PRIVATE : tsh(value));

/** What a sponsor is given: totals on one line, then what went through each of them. */
export default function Result({ url }: { url: string }) {
  const [data, setData] = useState<SponsorResult | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { let here = true; apiClient.get<SponsorResult>(`${url}/result`).then(({ data: found }) => { if (here) setData(found); }).catch((cause) => { if (here) setError(cause?.response?.data?.error || "The totals did not open. Please try again."); }); return () => { here = false; }; }, [url]);
  if (!data) return error ? <Note bad text={error} /> : <Waiting label="Loading totals" />;
  const print = async () => { setBusy(true); setError((await sealAndPrint(data.sealTicket!, `SPO-${(data.lastDay ?? "").replaceAll("-", "")}`, (details) => sponsorReportHtml(data, details))) ?? ""); setBusy(false); };
  const stops: Array<[LucideIcon, string, string, string]> = [
    [Ticket, n(data.entries), data.entries === 1 ? "entry" : "entries", tsh(data.entryMoney)], [BedDouble, n(data.stays), data.stays === 1 ? "stay" : "stays", `${n(data.nights)} event ${data.nights === 1 ? "night" : "nights"}`],
    [Hotel, places(data.places), "hosted", roomsIn(data.rooms)], [HandHeart, money(data.contribution), GIVEN_TO[data.contributionTo].toLowerCase().replace("nolsaf", "NoLSAF"), "from owners"],
  ];
  return (
    <div className={run.result}>
      <header><p><b>What the sponsors get</b>Totals only. No owner or guest is named.</p>
        {data.sealTicket ? <button type="button" className={pay.go} disabled={busy} onClick={() => void print()}>{busy ? <Loader2 className={pay.spin} aria-hidden /> : <Printer aria-hidden />}Print sealed</button> : <span>{data.over ? null : data.lastDay ? `Sealed after ${inWords(data.lastDay)}` : null}</span>}</header>
      <Note bad text={error} onClose={() => setError("")} />
      <ol>{stops.map(([Icon, big, word, more]) => <li key={word}><i aria-hidden><Icon /></i><b>{big}</b><span>{word}</span><small>{more}</small></li>)}</ol>
      {data.paidThrough.length ? <><h2>Paid to owners at each sponsor</h2><ul className={css.money}>{data.paidThrough.map((p) => <li key={p.provider} data-none={!p.owners || undefined}><i aria-hidden><Landmark /></i><span><b>{p.sponsor}</b><small>{p.owners ? `${n(p.owners)} ${p.owners === 1 ? "owner" : "owners"}` : "Nobody paid yet"}</small></span><strong>{p.owners ? money(p.amount) : tsh(0)}</strong></li>)}</ul></> : null}
    </div>
  );
}
